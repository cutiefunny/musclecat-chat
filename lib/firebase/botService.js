// lib/firebase/botService.js
import {
  db,
  collection,
  addDoc,
  query,
  orderBy,
  limit,
  getDocs,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  serverTimestamp,
} from "./clientApp";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "https://musclecat-hono.musclecat.workers.dev/api";

const parseProductsFromAnswer = (products) => {
  const parsedProducts = [];
  products.forEach((item) => {
    if (!item || typeof item !== "object") return;
    if ("name" in item && "price" in item) {
      parsedProducts.push({
        name: item.name,
        price: item.price
          ? String(item.price).includes("원")
            ? item.price
            : `${item.price}원`
          : "",
        barcode: item.barcode || "",
        image: item.image || null,
        category: item.category || "",
      });
      return;
    }
    Object.entries(item).forEach(([key, val]) => {
      if (key === "id" || key === "createTime" || key === "updateTime") return;
      if (val && typeof val === "object") {
        parsedProducts.push({
          name: key,
          price: val.price
            ? String(val.price).includes("원")
              ? val.price
              : `${val.price}원`
            : "",
          barcode: val.barcode || "",
          image: val.image || null,
          category: item.id || "",
        });
      }
    });
  });
  return parsedProducts;
};

/**
 * 봇 상태를 확인하고, 활성화 상태이면 AI 응답을 생성해 Firestore에 저장합니다.
 * @param {object} message - 새 메시지 데이터
 */
export const sendBotReply = async (message) => {
  const botStatusRef = doc(db, "settings", "bot");
  const callStateRef = doc(db, "settings", "bot_call_state");
  const listeningStateRef = doc(db, "settings", "bot_listening_state");

  const activateListeningMode = async () => {
    await setDoc(listeningStateRef, {
      isListening: true,
      expiresAt: Date.now() + 60 * 1000,
      updatedAt: serverTimestamp(),
    });
  };

  try {
    // 봇 ON 상태 확인 (OFF면 모든 봇 응답 중단)
    const docSnap = await getDoc(botStatusRef);
    if (!docSnap.exists() || docSnap.data().isActive === false) {
      return;
    }

    const isOwner =
      message.uid === "owner" || message.senderEmail === "cutiefunny@gmail.com";

    // 사장님이 대답하면 리스닝 모드 OFF (및 call 대기 상태도 해제)
    if (isOwner) {
      await Promise.all([
        deleteDoc(listeningStateRef).catch(() => {}),
        deleteDoc(callStateRef).catch(() => {}),
      ]);
    }

    if (message.type !== "text" || !message.text) {
      return;
    }

    // 0. 'call' 대기 상태 확인 (사장 제외, 1분 이내 다음 대답이면 무조건 /answer 호출)
    if (!isOwner) {
      const callStateSnap = await getDoc(callStateRef);
      if (callStateSnap.exists()) {
        const callState = callStateSnap.data();
        const expiresAt = callState.expiresAt || 0;

        if (callState.category === "call" && Date.now() < expiresAt) {
          await deleteDoc(callStateRef);

          try {
            const response = await fetch(`${API_BASE_URL}/answer`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ prompt: message.text, category: "call" }),
            });

            if (response.ok) {
              const data = await response.json();

              if (data && data.category === "call") {
                await setDoc(callStateRef, {
                  category: "call",
                  expiresAt: Date.now() + 60 * 1000,
                  updatedAt: serverTimestamp(),
                });
              }

              if (data && Array.isArray(data.products) && data.products.length > 0) {
                const parsedProducts = parseProductsFromAnswer(data.products);
                if (parsedProducts.length > 0) {
                  await addDoc(collection(db, "messages"), {
                    text: "",
                    type: "text",
                    sender: "근육고양이봇",
                    uid: "bot-01",
                    authUid: "bot-01",
                    products: parsedProducts,
                    productDisplayMode: data.productDisplayMode || "price",
                    timestamp: serverTimestamp(),
                  });
                  await activateListeningMode();
                }
              } else if (
                data &&
                data.needsAnswer !== false &&
                data.answer &&
                data.answer.trim()
              ) {
                await addDoc(collection(db, "messages"), {
                  text: data.answer.trim(),
                  type: "text",
                  sender: "근육고양이봇",
                  uid: "bot-01",
                  authUid: "bot-01",
                  timestamp: serverTimestamp(),
                });
                await activateListeningMode();
              }
            } else {
              console.error(
                `/answer (call follow-up) API failed with status ${response.status}`
              );
            }
          } catch (error) {
            console.error("Error calling /answer (call follow-up) API:", error);
          }
          return;
        } else if (callState.category === "call") {
          await deleteDoc(callStateRef);
        }
      }
    }

    // 1. 메시지에 "바코드", "얼마", "가격"이 포함된 경우 /product API 호출
    if (
      message.text &&
      (message.text.includes("바코드") ||
        message.text.includes("얼마") ||
        message.text.includes("가격"))
    ) {
      const isBarcodeInquiry = message.text.includes("바코드");
      try {
        const response = await fetch(`${API_BASE_URL}/product`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: message.text }),
        });

        if (response.ok) {
          const data = await response.json();
          const messageToSave = {
            sender: "근육고양이봇",
            uid: "bot-01",
            authUid: "bot-01",
            timestamp: serverTimestamp(),
            type: "text",
          };

          if (data.products && Array.isArray(data.products) && data.products.length > 0) {
            const parsedProducts = [];
            data.products.forEach((item) => {
              if (!item || typeof item !== "object") return;
              if (item.name) {
                parsedProducts.push(item);
                return;
              }
              Object.entries(item).forEach(([key, val]) => {
                if (key === "id" || key === "createTime" || key === "updateTime") return;
                if (val && typeof val === "object") {
                  parsedProducts.push({
                    name: key,
                    price: val.price
                      ? String(val.price).includes("원")
                        ? val.price
                        : `${val.price}원`
                      : "",
                    barcode: val.barcode || "",
                    image: val.image || null,
                    category: item.id || "",
                  });
                }
              });
            });

            if (parsedProducts.length > 0) {
              messageToSave.products = parsedProducts;
              messageToSave.productDisplayMode = isBarcodeInquiry ? "barcode" : "price";
              messageToSave.text = "";
            } else {
              messageToSave.text = "어떤 제품의 정보를 찾고 있냥?";
            }
          } else {
            messageToSave.text = "어떤 제품의 정보를 찾고 있냥?";
          }

          await addDoc(collection(db, "messages"), messageToSave);
          if (!isOwner) await activateListeningMode();
        } else {
          console.error(`/product API failed with status ${response.status}`);
          await addDoc(collection(db, "messages"), {
            text: "어떤 제품의 정보를 찾고 있냥?",
            type: "text",
            sender: "근육고양이봇",
            uid: "bot-01",
            authUid: "bot-01",
            timestamp: serverTimestamp(),
          });
        }
      } catch (error) {
        console.error("Error calling /product API:", error);
        await addDoc(collection(db, "messages"), {
          text: "어떤 제품의 정보를 찾고 있냥?",
          type: "text",
          sender: "근육고양이봇",
          uid: "bot-01",
          authUid: "bot-01",
          timestamp: serverTimestamp(),
        });
      }
      return;
    }

    // 2. 메시지에 "안녕", "?", "사장"이 포함되었거나 리스닝 모드가 ON(1분 이내)인 경우 /answer API 호출 (사장님 제외)
    if (!isOwner && message.text) {
      const hasKeyword =
        message.text.includes("안녕") ||
        message.text.includes("?") ||
        message.text.includes("사장");
      let isListeningActive = false;

      if (!hasKeyword) {
        const listeningSnap = await getDoc(listeningStateRef);
        if (listeningSnap.exists()) {
          const listeningData = listeningSnap.data();
          if (
            listeningData.isListening &&
            Date.now() < (listeningData.expiresAt || 0)
          ) {
            isListeningActive = true;
            await activateListeningMode();
          } else {
            await deleteDoc(listeningStateRef);
          }
        }
      }

      if (hasKeyword || isListeningActive) {
        try {
          const requestBody = { prompt: message.text };
          if (isListeningActive) {
            const recentQuery = query(
              collection(db, "messages"),
              orderBy("timestamp", "desc"),
              limit(10)
            );
            const recentSnap = await getDocs(recentQuery);
            const history = recentSnap.docs
              .map((d) => d.data())
              .filter((m) => m && m.type === "text" && m.text)
              .reverse()
              .map((m) => ({ sender: m.sender || "손님", text: m.text }));
            if (history.length > 0) {
              requestBody.history = history;
            }
          }

          const response = await fetch(`${API_BASE_URL}/answer`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(requestBody),
          });

          if (response.ok) {
            const data = await response.json();

            if (data && data.category === "call") {
              await setDoc(callStateRef, {
                category: "call",
                expiresAt: Date.now() + 60 * 1000,
                updatedAt: serverTimestamp(),
              });
            }

            if (data && Array.isArray(data.products) && data.products.length > 0) {
              const parsedProducts = parseProductsFromAnswer(data.products);
              if (parsedProducts.length > 0) {
                await addDoc(collection(db, "messages"), {
                  text: "",
                  type: "text",
                  sender: "근육고양이봇",
                  uid: "bot-01",
                  authUid: "bot-01",
                  products: parsedProducts,
                  productDisplayMode: data.productDisplayMode || "price",
                  timestamp: serverTimestamp(),
                });
                await activateListeningMode();
              }
            } else if (
              data &&
              data.needsAnswer !== false &&
              data.answer &&
              data.answer.trim()
            ) {
              await addDoc(collection(db, "messages"), {
                text: data.answer.trim(),
                type: "text",
                sender: "근육고양이봇",
                uid: "bot-01",
                authUid: "bot-01",
                timestamp: serverTimestamp(),
              });
              await activateListeningMode();
            }
          } else {
            console.error(`/answer API failed with status ${response.status}`);
          }
        } catch (error) {
          console.error("Error calling /answer API:", error);
        }
      }
    }
  } catch (error) {
    console.error("Error sending bot reply:", error);
  }
};
