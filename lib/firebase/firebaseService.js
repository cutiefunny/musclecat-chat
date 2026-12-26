// lib/firebase/firebaseService.js
import {
  db,
  collection,
  addDoc,
  query,
  orderBy,
  onSnapshot,
  serverTimestamp,
  doc,
  deleteDoc,
  setDoc,
  getDoc,
  updateDoc,
  writeBatch,
  where,
  app,
  runTransaction,
  limit,
  startAfter,
  getDocs,
  deleteField,
  increment,
} from "./clientApp";
import {
  storage,
  ref,
  uploadBytes,
  getDownloadURL,
  deleteObject,
} from "./clientApp";
import imageCompression from "browser-image-compression";
import { getMessaging, getToken } from "firebase/messaging";

// --- Message Service ---

const MESSAGES_PER_PAGE = 20; // 한 번에 불러올 메시지 수

/**
 * 최신 메시지 목록을 실시간으로 가져옵니다. (초기 로딩 및 새 메시지)
 * @param {function} onNewMessages - 새 메시지 목록을 인자로 받는 콜백 함수
 * @returns {function} - Unsubscribe 함수
 */
export const subscribeToLatestMessages = (onNewMessages) => {
  const q = query(
    collection(db, "messages"),
    orderBy("timestamp", "desc"),
    limit(MESSAGES_PER_PAGE)
  );

  return onSnapshot(q, (snapshot) => {
    const messages = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })).reverse();
    const lastVisible = snapshot.docs[snapshot.docs.length - 1];
    onNewMessages(messages, lastVisible);
  });
};

/**
 * 특정 메시지 이전의 메시지들을 가져옵니다. (무한 스크롤)
 * @param {DocumentSnapshot} lastVisible - 마지막으로 보였던 메시지의 스냅샷
 * @returns {Promise<{messages: Array, lastVisible: DocumentSnapshot}>}
 */
export const fetchPreviousMessages = async (lastVisible) => {
  if (!lastVisible) {
    console.log("No last visible message to fetch previous from.");
    return { messages: [], lastVisible: null };
  }

  const q = query(
    collection(db, "messages"),
    orderBy("timestamp", "desc"),
    startAfter(lastVisible),
    limit(MESSAGES_PER_PAGE)
  );

  const snapshot = await getDocs(q);
  const messages = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })).reverse();
  const newLastVisible = snapshot.docs[snapshot.docs.length - 1];

  return { messages, lastVisible: newLastVisible };
};

/**
 * [관리자용] 모든 메시지 목록을 실시간으로 가져옵니다.
 * @param {function} onNewMessages - 새 메시지 목록을 인자로 받는 콜백 함수
 * @returns {function} - Unsubscribe 함수
 */
export const subscribeToAllMessages = (onNewMessages) => {
  const q = query(collection(db, "messages"), orderBy("timestamp", "desc"));

  return onSnapshot(q, (snapshot) => {
    const messages = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    onNewMessages(messages);
  });
};


/**
 * 새로운 메시지를 전송합니다.
 * 사장(관리자) 메시지가 아닌 경우 Muse 모니터링용 카운터(`muse_events/counters`)도 함께 증가시킵니다.
 * @param {object} messageData - { text, imageUrl, storagePath, type, sender, uid, authUid, replyTo }
 * @param {object} [options] - { isAdmin?: boolean }
 * @returns {Promise<void>}
 */
export const sendMessage = async (messageData, options = {}) => {
  const isAdmin = Boolean(options.isAdmin || messageData?.uid === "owner");
  const payload = {
    ...messageData,
    timestamp: serverTimestamp(),
    reactions: [],
    readBy: [messageData.authUid],
  };

  if (isAdmin) {
    await addDoc(collection(db, "messages"), payload);
    return;
  }

  const batch = writeBatch(db);
  const newMsgRef = doc(collection(db, "messages"));
  const counterRef = doc(db, "muse_events", "counters");
  const latestMessage =
    (typeof messageData.text === "string" && messageData.text.trim()) ||
    (messageData.type === "photo" ? "[사진]" : messageData.type === "emoticon" ? "[이모티콘]" : "");

  batch.set(newMsgRef, payload);
  batch.set(
    counterRef,
    {
      chatbot_messages: increment(1),
      chatbot_messages_latest_message: latestMessage,
    },
    { merge: true }
  );
  await batch.commit();
};

/**
 * 메시지를 삭제합니다.
 * @param {object} message - 삭제할 메시지 객체
 * @returns {Promise<void>}
 */
export const deleteMessage = async (message) => {
  await deleteDoc(doc(db, "messages", message.id));
  if (message.imageUrl && message.type === "photo") {
    try {
      let imageRef;
      if (message.storagePath) {
        // New, robust way
        imageRef = ref(storage, message.storagePath);
      } else {
        // Old, fragile way (fallback)
        const imagePath = new URL(message.imageUrl).pathname.split('/o/')[1].split('?')[0];
        const decodedPath = decodeURIComponent(imagePath);
        imageRef = ref(storage, decodedPath);
      }
      await deleteObject(imageRef);
    } catch (e) {
      console.error("Error parsing storage URL or deleting object:", e)
    }
  }
};

/**
 * 메시지에 반응을 추가하거나 업데이트/제거합니다.
 * @param {string} messageId - 메시지 ID
 * @param {object} reaction - { emoji, user }
 * @returns {Promise<void>}
 */
export const addReaction = async (messageId, reaction) => {
  const messageRef = doc(db, "messages", messageId);
  try {
    await runTransaction(db, async (transaction) => {
      const messageDoc = await transaction.get(messageRef);
      if (!messageDoc.exists()) {
        throw "Document does not exist!";
      }

      const currentReactions = messageDoc.data().reactions || [];
      const existingReactionIndex = currentReactions.findIndex(r => r.user === reaction.user);

      if (existingReactionIndex > -1) {
        if (currentReactions[existingReactionIndex].emoji === reaction.emoji) {
          currentReactions.splice(existingReactionIndex, 1);
        } else {
          currentReactions[existingReactionIndex] = reaction;
        }
      } else {
        currentReactions.push(reaction);
      }

      transaction.update(messageRef, { reactions: currentReactions });
    });
  } catch (e) {
    console.error("Transaction failed: ", e);
  }
};

/**
 * 읽지 않은 메시지 수를 실시간으로 구독합니다.
 * @param {string} currentAuthUid - 현재 사용자 Auth UID
 * @param {function} onUnreadCountChange - 읽지 않은 메시지 수를 인자로 받는 콜백
 * @returns {function} - Unsubscribe 함수
 */
export const subscribeToUnreadMessages = (currentAuthUid, onUnreadCountChange) => {
  if (!currentAuthUid) return () => { };

  const messagesRef = collection(db, "messages");
  const q = query(
    messagesRef,
    where("authUid", "!=", currentAuthUid)
  );

  return onSnapshot(q, (snapshot) => {
    let unreadCount = 0;
    snapshot.forEach((doc) => {
      const message = doc.data();
      if (!message.readBy || !message.readBy.includes(currentAuthUid)) {
        unreadCount++;
      }
    });
    onUnreadCountChange(unreadCount);
  });
};


/**
 * 내가 받지 않은 모든 메시지를 읽음으로 표시합니다.
 * @param {string} currentAuthUid - 현재 사용자 Auth UID
 */
export const markMessagesAsRead = async (currentAuthUid) => {
  if (!currentAuthUid) return;

  const messagesRef = collection(db, "messages");
  const q = query(messagesRef, where("authUid", "!=", currentAuthUid));

  try {
    const snapshot = await getDocs(q);
    const batch = writeBatch(db);
    let updates = 0;

    snapshot.forEach(docSnap => {
      const message = docSnap.data();
      if (!message.readBy || !message.readBy.includes(currentAuthUid)) {
        const currentReadBy = message.readBy || [];
        batch.update(doc(db, "messages", docSnap.id), {
          readBy: [...currentReadBy, currentAuthUid]
        });
        updates++;
      }
    });

    if (updates > 0) {
      await batch.commit();
      console.log(`${updates} messages marked as read.`);
    }
  } catch (error) {
    console.error("Error marking messages as read: ", error);
  }
};


// --- User Service ---

/**
 * 사용자 목록을 실시간으로 가져옵니다.
 * @param {function} onNewUsers - 사용자 목록을 인자로 받는 콜백 함수
 * @returns {function} - Unsubscribe 함수
 */
export const subscribeToUsers = (onNewUsers) => {
  const q = query(collection(db, "users"));
  return onSnapshot(q, (snapshot) => {
    const users = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    onNewUsers(users);
  });
};

/**
 * 사용자 프로필을 업데이트합니다.
 * @param {string} uid - 사용자 UID
 * @param {object} data - { displayName, photoURL }
 * @returns {Promise<void>}
 */
export const updateUserProfile = async (uid, data) => {
  const userDocRef = doc(db, "users", uid);
  await setDoc(userDocRef, data, { merge: true });
};

/**
 * 사용자 정보를 가져오거나 생성합니다.
 * @param {object} user - Firebase Auth 사용자 객체
 * @returns {Promise<object>} - 사용자 데이터
 */
export const getUserProfile = async (user) => {
  const userRef = doc(db, "users", user.uid);
  const userSnap = await getDoc(userRef);
  if (!userSnap.exists()) {
    const newUser = {
      displayName: user.displayName || null,
      photoURL: user.photoURL,
      email: user.email,
    };
    await setDoc(userRef, newUser);
    return newUser;
  }
  return userSnap.data();
};


// --- Storage Service ---

/**
 * 이미지를 압축하고 업로드합니다.
 * @param {File} imageFile - 이미지 파일
 * @param {string} path - 업로드 경로 (e.g., 'chat_images/uid')
 * @param {object} customOptions - browser-image-compression에 전달할 커스텀 옵션
 * @returns {Promise<{downloadURL: string, storagePath: string}>} - 업로드된 이미지 URL과 스토리지 경로
 */
export const compressAndUploadImage = async (imageFile, path, customOptions = {}) => {
  // GIF 파일은 애니메이션 유지를 위해 압축/변환 없이 원본 그대로 업로드
  if (
    imageFile?.type === 'image/gif' ||
    imageFile?.name?.toLowerCase().endsWith('.gif')
  ) {
    const gifPath = `${path}/${Date.now()}.gif`;
    return await uploadImage(imageFile, gifPath);
  }

  const defaultOptions = {
    maxSizeMB: 0.2,
    maxWidthOrHeight: 800,
    useWebWorker: true,
  };

  const options = { ...defaultOptions, ...customOptions };

  const compressionAttempts = [
    { type: 'image/avif', extension: 'avif' },
    { type: 'image/webp', extension: 'webp' },
    { type: 'image/jpeg', extension: 'jpeg' },
  ];

  for (const attempt of compressionAttempts) {
    try {
      const filePath = `${path}/${Date.now()}.${attempt.extension}`;
      const compressedFile = await imageCompression(imageFile, { ...options, fileType: attempt.type });
      return await uploadImage(compressedFile, filePath);
    } catch (error) {
      console.warn(`${attempt.type} compression failed, trying next format...`, error);
    }
  }

  // 모든 압축 시도가 실패하면 원본 이미지 업로드 시도 (혹은 에러 처리)
  console.warn('All image compression attempts failed. Uploading original image.');
  const originalPath = `${path}/${Date.now()}`;
  return await uploadImage(imageFile, originalPath);
};


/**
 * 파일을 Storage에 업로드합니다.
 * @param {File} file - 업로드할 파일
 * @param {string} fullPath - 전체 저장 경로 (e.g., 'chat_images/uid/timestamp.jpg')
 * @returns {Promise<{downloadURL: string, storagePath: string}>} - 업로드된 파일 URL과 스토리지 경로
 */
export const uploadImage = async (file, fullPath) => {
  const storageRef = ref(storage, fullPath);
  await uploadBytes(storageRef, file);
  const downloadURL = await getDownloadURL(storageRef);
  return { downloadURL, storagePath: fullPath };
};


// --- Emoticon Service ---

/**
 * 이모티콘 목록을 실시간으로 가져옵니다.
 * @param {function} onNewEmoticons - 이모티콘 목록을 인자로 받는 콜백 함수
 * @returns {function} - Unsubscribe 함수
 */
export const subscribeToEmoticons = (onNewEmoticons) => {
  const q = query(collection(db, "emoticons"), orderBy("category"), orderBy("order", "asc"));
  return onSnapshot(q, (snapshot) => {
    const emoticons = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    onNewEmoticons(emoticons);
  });
};

/**
 * 새 이모티콘을 추가합니다.
 * @param {File} imageFile - 이모티콘 이미지 파일
 * @param {string} category - 카테고리
 * @param {number} order - 정렬 순서
 * @returns {Promise<void>}
 */
export const addEmoticon = async (imageFile, category, order) => {
  const emoticonOptions = {
    maxSizeMB: 0.1,
    maxWidthOrHeight: 200,
  };
  const { downloadURL, storagePath } = await compressAndUploadImage(imageFile, `emoticons/${category}`, emoticonOptions);
  await addDoc(collection(db, "emoticons"), {
    url: downloadURL,
    storagePath: storagePath,
    category,
    order,
    createdAt: serverTimestamp(),
  });
};

/**
 * 이모티콘을 삭제합니다.
 * @param {object} emoticon - 삭제할 이모티콘 객체
 * @returns {Promise<void>}
 */
export const deleteEmoticon = async (emoticon) => {
  await deleteDoc(doc(db, "emoticons", emoticon.id));
  if (emoticon.storagePath) {
    const imageRef = ref(storage, emoticon.storagePath);
    await deleteObject(imageRef);
  } else if (emoticon.url) { // Fallback for old data
    const imageRef = ref(storage, emoticon.url);
    await deleteObject(imageRef);
  }
};

/**
 * 이모티콘 순서를 업데이트합니다.
 * @param {Array<object>} emoticons - 순서가 변경된 이모티콘 목록
 * @returns {Promise<void>}
 */
export const updateEmoticonOrder = async (emoticons) => {
  const batch = writeBatch(db);
  emoticons.forEach((emoticon, index) => {
    const docRef = doc(db, "emoticons", emoticon.id);
    batch.update(docRef, { order: index });
  });
  await batch.commit();
};

// --- Typing Status Service ---

/**
 * 현재 사용자의 타이핑 상태를 Firestore에 설정/해제합니다.
 * @param {string} uid - 현재 사용자 Auth UID
 * @param {string} displayName - 현재 사용자 이름
 * @param {boolean} isTyping - 타이핑 중인지 여부
 */
export const setUserTypingStatus = async (uid, displayName, isTyping) => {
  const typingRef = doc(db, 'typing_status', uid);
  if (isTyping) {
    await setDoc(typingRef, { displayName, timestamp: serverTimestamp() });
  } else {
    await deleteDoc(typingRef);
  }
};

/**
 * 타이핑 중인 다른 사용자 목록을 실시간으로 구독합니다.
 * @param {string} currentUid - 현재 사용자의 Auth UID
 * @param {function} onTypingUsersChange - 타이핑 중인 사용자 목록을 인자로 받는 콜백
 * @returns {function} - Unsubscribe 함수
 */
export const subscribeToTypingStatus = (currentUid, onTypingUsersChange) => {
  const oneMinuteAgo = new Date(Date.now() - 60 * 1000);
  const q = query(
    collection(db, 'typing_status'),
    where('timestamp', '>', oneMinuteAgo)
  );

  return onSnapshot(q, (snapshot) => {
    const typingUsers = [];
    snapshot.forEach((doc) => {
      if (doc.id !== currentUid) {
        typingUsers.push({ id: doc.id, ...doc.data() });
      }
    });
    onTypingUsersChange(typingUsers);
  });
};

// --- FCM (Push Notification) Service ---

/**
 * FCM 메시징 객체를 가져옵니다.
 * @returns {import("firebase/messaging").Messaging | null}
 */
export const getFCM = () => {
  if (typeof window !== 'undefined' && "serviceWorker" in navigator) {
    return getMessaging(app);
  }
  return null;
}

/**
 * 사용자에게 알림 권한을 요청하고 FCM 토큰을 가져옵니다.
 * @returns {Promise<string|null>} FCM 토큰 또는 null
 */
export const requestNotificationPermission = async () => {
  try {
    const messaging = getFCM();
    if (!messaging) return null;

    const permission = await Notification.requestPermission();
    if (permission === "granted") {
      // Service Worker 명시적 등록
      let serviceWorkerRegistration;

      if ('serviceWorker' in navigator) {
        try {
          // route.js가 제공하는 SW 파일 경로 등록
          serviceWorkerRegistration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
          console.log('Service Worker registration successful with scope: ', serviceWorkerRegistration.scope);
        } catch (err) {
          console.error('Service Worker registration failed: ', err);
        }
      }

      // getToken 호출 시 serviceWorkerRegistration 옵션 전달
      const token = await getToken(messaging, {
        vapidKey: process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY,
        serviceWorkerRegistration: serviceWorkerRegistration
      });
      return token;
    } else {
      console.log("알림 권한이 거부되었습니다.");
      return null;
    }
  } catch (error) {
    console.error("FCM 토큰을 가져오는 중 오류 발생:", error);
    return null;
  }
};

/**
 * Firestore에 사용자의 FCM 토큰을 저장합니다.
 * @param {string} userId - 사용자 UID
 * @param {string} token - FCM 토큰
 */
export const saveFcmToken = async (userId, token) => {
  if (!userId || !token) return;
  const userRef = doc(db, "users", userId);
  await updateDoc(userRef, { fcmToken: token });
};

// --- Bot Status Service ---

/**
 * Firestore에서 봇의 현재 상태를 가져옵니다.
 * @returns {Promise<boolean>} 봇의 활성화 상태 (기본값: true)
 */
export const getBotStatus = async () => {
  const statusRef = doc(db, "settings", "bot");
  const docSnap = await getDoc(statusRef);
  if (docSnap.exists()) {
    return docSnap.data().isActive;
  }
  await setDoc(statusRef, { isActive: true });
  return true;
};

/**
 * Firestore에 봇의 상태를 업데이트합니다.
 * @param {boolean} isActive - 새로운 봇 활성화 상태
 * @returns {Promise<void>}
 */
export const setBotStatus = async (isActive) => {
  const statusRef = doc(db, "settings", "bot");
  await setDoc(statusRef, { isActive });
};

// --- UI Settings Service ---

// --- Notice Service ---

/**
 * 공지사항을 실시간으로 구독합니다.
 * @param {function} onNoticeChange - 공지사항 객체를 인자로 받는 콜백
 * @returns {function} - Unsubscribe 함수
 */
export const subscribeToNotice = (onNoticeChange) => {
  const noticeRef = doc(db, "settings", "notice");
  return onSnapshot(noticeRef, (docSnap) => {
    if (docSnap.exists()) {
      onNoticeChange(docSnap.data());
    } else {
      const defaultNotice = { text: "", isVisible: false };
      setDoc(noticeRef, defaultNotice);
      onNoticeChange(defaultNotice);
    }
  });
};

/**
 * 공지사항을 업데이트합니다.
 * @param {object} newNotice - 업데이트할 공지사항 객체 (예: { text: "공지입니다", isVisible: true })
 */
export const updateNotice = async (newNotice) => {
  const noticeRef = doc(db, "settings", "notice");
  await setDoc(noticeRef, newNotice, { merge: true });
};


// --- Product Service ---

/**
 * Firestore products 컬렉션에서 전체 카테고리 문서를 가져와
 * 단일 상품 리스트(카테고리, 상품명, 가격, 바코드, 이미지 등)로 파싱하여 반환합니다.
 * @returns {Promise<Array<{category: string, name: string, price: string, barcode: string, image?: string}>>}
 */
export const getAllProducts = async () => {
  try {
    const productsCol = collection(db, "products");
    const snapshot = await getDocs(productsCol);
    const productList = [];

    snapshot.docs.forEach((docSnap) => {
      const categoryId = docSnap.id; // 예: "가방", "문구", "키링", "티셔츠"
      const data = docSnap.data();

      // 메타데이터 필드 제외하고 상품 아이템 순회
      Object.entries(data).forEach(([key, value]) => {
        if (key === "id" || key === "createTime" || key === "updateTime") return;
        if (value && typeof value === "object") {
          productList.push({
            category: categoryId,
            name: key,
            price: value.price || "",
            barcode: value.barcode || "",
            image: value.image || null,
          });
        }
      });
    });

    return productList;
  } catch (error) {
    console.error("Error fetching products:", error);
    throw error;
  }
};

/**
 * 신규 상품 추가
 * @param {string} category - 카테고리 (문서 ID)
 * @param {string} name - 상품명 (필드 키)
 * @param {object} productData - { price, barcode, image }
 */
export const addProduct = async (category, name, productData) => {
  const categoryRef = doc(db, "products", category.trim());
  const payload = {
    [name.trim()]: {
      price: productData.price ? productData.price.trim() : "",
      barcode: productData.barcode ? productData.barcode.trim() : "",
      ...(productData.image ? { image: productData.image.trim() } : {}),
    },
    updateTime: serverTimestamp(),
  };

  await setDoc(categoryRef, payload, { merge: true });
};

/**
 * 상품 정보 수정 (상품명 변경 시 이전 필드 삭제 및 신규 필드 생성 지원)
 * @param {string} prevCategory - 기존 카테고리
 * @param {string} prevName - 기존 상품명
 * @param {string} newCategory - 새 카테고리
 * @param {string} newName - 새 상품명
 * @param {object} productData - { price, barcode, image }
 */
export const updateProduct = async (prevCategory, prevName, newCategory, newName, productData) => {
  const pCat = prevCategory.trim();
  const pName = prevName.trim();
  const nCat = newCategory.trim();
  const nName = newName.trim();

  const newProductPayload = {
    price: productData.price ? productData.price.trim() : "",
    barcode: productData.barcode ? productData.barcode.trim() : "",
    ...(productData.image ? { image: productData.image.trim() } : {}),
  };

  // 1. 카테고리와 상품명이 모두 동일한 경우: 해당 필드 덮어쓰기
  if (pCat === nCat && pName === nName) {
    const categoryRef = doc(db, "products", nCat);
    await setDoc(categoryRef, {
      [nName]: newProductPayload,
      updateTime: serverTimestamp(),
    }, { merge: true });
    return;
  }

  // 2. 카테고리는 같고 상품명만 변경된 경우: 이전 필드 삭제 + 새 필드 저장
  if (pCat === nCat) {
    const categoryRef = doc(db, "products", nCat);
    await updateDoc(categoryRef, {
      [pName]: deleteField(),
      [nName]: newProductPayload,
      updateTime: serverTimestamp(),
    });
    return;
  }

  // 3. 카테고리가 달라진 경우: 이전 카테고리 문서에서 삭제 + 새 카테고리 문서에 추가
  const prevRef = doc(db, "products", pCat);
  const newRef = doc(db, "products", nCat);

  await updateDoc(prevRef, {
    [pName]: deleteField(),
    updateTime: serverTimestamp(),
  });

  await setDoc(newRef, {
    [nName]: newProductPayload,
    updateTime: serverTimestamp(),
  }, { merge: true });
};

/**
 * 상품 삭제
 * @param {string} category - 카테고리
 * @param {string} name - 상품명
 */
export const deleteProduct = async (category, name) => {
  const categoryRef = doc(db, "products", category.trim());
  await updateDoc(categoryRef, {
    [name.trim()]: deleteField(),
    updateTime: serverTimestamp(),
  });
};

/**
 * musclecat-toon의 Worker API로부터 상품 원본 문서를 가져와
 * 현재 프로젝트(musclecat-mart)의 Firestore products 컬렉션으로 복사/동기화합니다.
 */
export const migrateProductsFromWorkerApi = async () => {
  const response = await fetch("https://musclecat-hono.musclecat.workers.dev/api/products", {
    method: "GET",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Worker API 조회 실패 (HTTP ${response.status})`);
  }

  const data = await response.json();
  if (!data || !Array.isArray(data.documents)) {
    throw new Error("Worker API 응답에 documents 목록이 없습니다.");
  }

  let copiedCount = 0;
  for (const docData of data.documents) {
    const categoryId = docData.id;
    if (!categoryId) continue;

    const targetRef = doc(db, "products", categoryId);

    // id를 제외한 나머지 상품 및 시간 메타데이터 복사
    const { id, ...payload } = docData;

    await setDoc(targetRef, {
      ...payload,
      updateTime: serverTimestamp(),
    }, { merge: true });

    copiedCount++;
  }

  return copiedCount;
};

/**
 * UI 설정(메시지 모달 활성화 여부 등)을 실시간으로 구독합니다.
 * @param {function} onSettingsChange - 설정 객체를 인자로 받는 콜백
 * @returns {function} - Unsubscribe 함수
 */
export const subscribeToUiSettings = (onSettingsChange) => {
  const settingsRef = doc(db, "settings", "ui");
  return onSnapshot(settingsRef, (docSnap) => {
    if (docSnap.exists()) {
      onSettingsChange(docSnap.data());
    } else {
      // 문서가 없으면 기본값 생성
      const defaultSettings = { isMessageModalActive: true, isSnowActive: false };
      setDoc(settingsRef, defaultSettings);
      onSettingsChange(defaultSettings);
    }
  });
};

/**
 * UI 설정을 업데이트합니다.
 * @param {object} newSettings - 업데이트할 설정 객체 (예: { isMessageModalActive: false })
 */
export const updateUiSettings = async (newSettings) => {
  const settingsRef = doc(db, "settings", "ui");
  await setDoc(settingsRef, newSettings, { merge: true });
};