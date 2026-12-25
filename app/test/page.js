// app/test/page.js
"use client";

import React, { useState, useEffect, useRef } from "react";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import AnimatedSpriteEmoticon from "@/components/AnimatedSpriteEmoticon";
import {
  Camera,
  Smile,
  Send,
  User,
  Bot,
  Settings,
  Trash2,
  RotateCcw,
  MessageSquare,
  ShieldCheck,
  Store,
  Monitor,
  X
} from "lucide-react";
import { cn } from "@/lib/utils";

// Mock Data & Constants
const MOCK_USERS = {
  owner: { uid: 'owner', authUid: 'owner-id', name: '사장님', displayName: '사장님', photoURL: '/images/nyanya.jpg', role: 'owner' },
  branch1: { uid: 'branch1', authUid: 'branch1-id', name: '1호점', displayName: '1호점', photoURL: '/images/icon.png', role: 'customer' },
  branch2: { uid: 'branch2', authUid: 'branch2-id', name: '2호점', displayName: '2호점', photoURL: '/images/icon.png', role: 'customer' },
  branch3: { uid: 'branch3', authUid: 'branch3-id', name: '3호점', displayName: '3호점', photoURL: '/images/icon.png', role: 'customer' },
  guest: { uid: 'guest', authUid: 'guest-id', name: '손님', displayName: '손님', photoURL: '/images/icon.png', role: 'customer' },
};

const INITIAL_MESSAGES = [
  { id: '1', text: '안녕하세요! 근육고양이 테스트 모드입니다.', sender: '근육고양이봇', uid: 'bot-01', authUid: 'bot-01', timestamp: new Date(), type: 'text' },
  { id: '2', text: '이 페이지에서의 대화는 DB에 저장되지 않습니다.', sender: '사장님', uid: 'owner', authUid: 'owner-id', timestamp: new Date(), type: 'text' },
];

const renderMessageText = (text) => {
  if (!text) return null;
  const imageRegex = /!\[([^\]]*)\]\((.*?)\)/g;
  const parts = [];
  let lastIndex = 0;
  let match;

  while ((match = imageRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(<span key={`text-${lastIndex}`}>{text.substring(lastIndex, match.index)}</span>);
    }
    parts.push(
      <img key={`img-${match.index}`} src={match[2]} alt={match[1] || 'attached'} className="max-w-[200px] my-2 rounded border border-gray-100 object-cover block" />
    );
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push(<span key={`text-${lastIndex}`}>{text.substring(lastIndex)}</span>);
  }

  return <>{parts}</>;
};

export default function TestSimulationPage() {
  const [messages, setMessages] = useState(INITIAL_MESSAGES);
  const [activeUser, setActiveUser] = useState(MOCK_USERS.owner);
  const [newMessage, setNewMessage] = useState("");
  const [isBotActive, setIsBotActive] = useState(true);
  const [showConfig, setShowConfig] = useState(true);
  const [backendEnv, setBackendEnv] = useState(process.env.NODE_ENV === "production" ? "server" : "local");
  const [apiLog, setApiLog] = useState(null); // 💡 API 호출 로그 상태 추가
  const [selectedImageUrl, setSelectedImageUrl] = useState(null); // 💡 이미지 모달 상태 추가
  const [isEmoticonPickerOpen, setIsEmoticonPickerOpen] = useState(false);

  const scrollViewportRef = useRef(null);
  const inputRef = useRef(null);
  const callStateRef = useRef({ category: null, expiresAt: 0 });
  const listeningStateRef = useRef({ isListening: false, expiresAt: 0 });

  // Auto scroll to bottom
  useEffect(() => {
    if (scrollViewportRef.current) {
      const scrollElement = scrollViewportRef.current.querySelector('[data-radix-scroll-area-viewport]');
      if (scrollElement) {
        scrollElement.scrollTop = scrollElement.scrollHeight;
      }
    }
  }, [messages]);

  const handleSendMessage = (text, senderOverride = null) => {
    if (!text.trim()) return;

    const user = senderOverride || activeUser;
    const newMsg = {
      id: Date.now().toString(),
      text,
      sender: user.displayName,
      uid: user.uid,
      authUid: user.authUid,
      timestamp: new Date(),
      type: 'text'
    };

    setMessages(prev => [...prev, newMsg]);
    setNewMessage("");

    // Simulate Bot Response if active
    if (user.uid !== 'bot-01') {
      setTimeout(() => {
        simulateBotResponse(text, user);
      }, 500);
    }
  };

  const simulateBotResponse = async (userText, user) => {
    if (!isBotActive) return;

    const baseUrl = backendEnv === 'local' ? 'http://localhost:8787/api' : 'https://musclecat-hono.musclecat.workers.dev/api';

    const activateListeningMode = () => {
      listeningStateRef.current = { isListening: true, expiresAt: Date.now() + 60 * 1000 };
    };

    // 0. 'call' 대기 상태 확인 (사장 제외, 1분 이내 다음 대답이면 무조건 /answer 호출)
    const isOwner = user?.uid === 'owner';
    if (isOwner) {
      // 사장님이 대답하면 리스닝 모드 OFF
      listeningStateRef.current = { isListening: false, expiresAt: 0 };
      callStateRef.current = { category: null, expiresAt: 0 };
    }
    if (!isOwner && callStateRef.current.category === 'call') {
      if (Date.now() < callStateRef.current.expiresAt) {
        callStateRef.current = { category: null, expiresAt: 0 };
        const apiUrl = `${baseUrl}/answer`;
        const requestBody = { prompt: userText, category: 'call' };

        try {
          const response = await fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody),
          });

          if (response.ok) {
            const data = await response.json();
            setApiLog({
              url: apiUrl,
              method: 'POST',
              request: requestBody,
              response: data,
              status: response.status,
              timestamp: new Date().toLocaleTimeString()
            });

            if (data && data.category === 'call') {
              callStateRef.current = { category: 'call', expiresAt: Date.now() + 60 * 1000 };
            }

            if (data && Array.isArray(data.products) && data.products.length > 0) {
              const parsedProducts = [];
              data.products.forEach(item => {
                if (!item || typeof item !== 'object') return;
                if ('name' in item && 'price' in item) {
                  parsedProducts.push({
                    name: item.name,
                    price: item.price ? (String(item.price).includes('원') ? item.price : `${item.price}원`) : '',
                    barcode: item.barcode || '',
                    image: item.image || null,
                    category: item.category || ''
                  });
                  return;
                }
                Object.entries(item).forEach(([key, val]) => {
                  if (key === 'id' || key === 'createTime' || key === 'updateTime') return;
                  if (val && typeof val === 'object') {
                    parsedProducts.push({
                      name: key,
                      price: val.price ? (String(val.price).includes('원') ? val.price : `${val.price}원`) : '',
                      barcode: val.barcode || '',
                      image: val.image || null,
                      category: item.id || ''
                    });
                  }
                });
              });

              if (parsedProducts.length > 0) {
                setMessages(prev => [...prev, {
                  id: (Date.now() + 1).toString(),
                  sender: '근육고양이봇',
                  uid: 'bot-01',
                  authUid: 'bot-01',
                  timestamp: new Date(),
                  text: "",
                  type: 'text',
                  products: parsedProducts,
                  productDisplayMode: data.productDisplayMode || 'price'
                }]);
                activateListeningMode();
              }
            } else if (data && data.needsAnswer !== false && data.answer && data.answer.trim()) {
              const botMsg = {
                id: (Date.now() + 1).toString(),
                sender: '근육고양이봇',
                uid: 'bot-01',
                authUid: 'bot-01',
                timestamp: new Date(),
                text: data.answer.trim(),
                type: 'text'
              };
              setMessages(prev => [...prev, botMsg]);
              activateListeningMode();
            }
          }
        } catch (error) {
          console.error("Error calling /answer (call follow-up) API in test:", error);
        }
        return;
      } else {
        callStateRef.current = { category: null, expiresAt: 0 };
      }
    }

    // 메시지에 "바코드", "얼마", "가격"이 포함된 경우 /product API 호출로 일원화
    if (userText.includes('바코드') || userText.includes('얼마') || userText.includes('가격')) {
      const isBarcodeInquiry = userText.includes('바코드');
      const apiUrl = `${baseUrl}/product`;
      const requestBody = { prompt: userText };

      try {
        const response = await fetch(apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
        });

        if (response.ok) {
          const data = await response.json();
          setApiLog({
            url: apiUrl,
            method: 'POST',
            request: requestBody,
            response: data,
            status: response.status,
            timestamp: new Date().toLocaleTimeString()
          });

          const botMsg = {
            id: (Date.now() + 1).toString(),
            sender: '근육고양이봇',
            uid: 'bot-01',
            authUid: 'bot-01',
            timestamp: new Date(),
            text: "",
            type: 'text'
          };

          if (data.products && Array.isArray(data.products) && data.products.length > 0) {
            const parsedProducts = [];
            data.products.forEach(item => {
              if (!item || typeof item !== 'object') return;
              if (item.name) {
                parsedProducts.push(item);
                return;
              }
              Object.entries(item).forEach(([key, val]) => {
                if (key === 'id' || key === 'createTime' || key === 'updateTime') return;
                if (val && typeof val === 'object') {
                  parsedProducts.push({
                    name: key,
                    price: val.price ? (val.price.includes('원') ? val.price : `${val.price}원`) : '',
                    barcode: val.barcode || '',
                    image: val.image || null,
                    category: item.id || ''
                  });
                }
              });
            });

            if (parsedProducts.length > 0) {
              botMsg.products = parsedProducts;
              botMsg.productDisplayMode = isBarcodeInquiry ? 'barcode' : 'price';
              botMsg.text = ""; // reason 생략하고 목록만 표시
            } else {
              botMsg.text = "어떤 제품의 바코드를 찾고 있냥?";
            }
          } else {
            botMsg.text = "어떤 제품의 바코드를 찾고 있냥?";
          }

          setMessages(prev => [...prev, botMsg]);
          if (!isOwner) activateListeningMode();
        } else {
          // 실패 시 기본 멘트
          setMessages(prev => [...prev, {
            id: (Date.now() + 1).toString(),
            sender: '근육고양이봇',
            uid: 'bot-01',
            authUid: 'bot-01',
            timestamp: new Date(),
            text: "어떤 제품의 바코드를 찾고 있냥?",
            type: 'text'
          }]);
        }
      } catch (error) {
        console.error("Error calling /product API in test:", error);
        setMessages(prev => [...prev, {
          id: (Date.now() + 1).toString(),
          sender: '근육고양이봇',
          uid: 'bot-01',
          authUid: 'bot-01',
          timestamp: new Date(),
          text: "어떤 제품의 바코드를 찾고 있냥?",
          type: 'text'
        }]);
      }
      return;
    }

    // 메시지에 "안녕", "?", "사장"이 포함되었거나 리스닝 모드가 ON(1분 이내)인 경우 /answer API 호출 (사장님 제외)
    if (!isOwner) {
      const hasKeyword = userText.includes('안녕') || userText.includes('?') || userText.includes('사장');
      let isListeningActive = false;

      if (!hasKeyword && listeningStateRef.current.isListening) {
        if (Date.now() < listeningStateRef.current.expiresAt) {
          isListeningActive = true;
          activateListeningMode(); // 고객 대화 시 1분 타이머 갱신
        } else {
          listeningStateRef.current = { isListening: false, expiresAt: 0 };
        }
      }

      if (hasKeyword || isListeningActive) {
        const apiUrl = `${baseUrl}/answer`;
        const requestBody = { prompt: userText };
        if (isListeningActive) {
          const history = [
            ...messages.filter(m => m && m.type === 'text' && m.text).map(m => ({ sender: m.sender || '손님', text: m.text })),
            { sender: user?.displayName || '손님', text: userText }
          ].slice(-10);
          if (history.length > 0) {
            requestBody.history = history;
          }
        }

        try {
          const response = await fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody),
          });

          if (response.ok) {
            const data = await response.json();
            setApiLog({
              url: apiUrl,
              method: 'POST',
              request: requestBody,
              response: data,
              status: response.status,
              timestamp: new Date().toLocaleTimeString()
            });

            if (data && data.category === 'call') {
              callStateRef.current = { category: 'call', expiresAt: Date.now() + 60 * 1000 };
            }

            if (data && Array.isArray(data.products) && data.products.length > 0) {
              const parsedProducts = [];
              data.products.forEach(item => {
                if (!item || typeof item !== 'object') return;
                if ('name' in item && 'price' in item) {
                  parsedProducts.push({
                    name: item.name,
                    price: item.price ? (String(item.price).includes('원') ? item.price : `${item.price}원`) : '',
                    barcode: item.barcode || '',
                    image: item.image || null,
                    category: item.category || ''
                  });
                  return;
                }
                Object.entries(item).forEach(([key, val]) => {
                  if (key === 'id' || key === 'createTime' || key === 'updateTime') return;
                  if (val && typeof val === 'object') {
                    parsedProducts.push({
                      name: key,
                      price: val.price ? (String(val.price).includes('원') ? val.price : `${val.price}원`) : '',
                      barcode: val.barcode || '',
                      image: val.image || null,
                      category: item.id || ''
                    });
                  }
                });
              });

              if (parsedProducts.length > 0) {
                setMessages(prev => [...prev, {
                  id: (Date.now() + 1).toString(),
                  sender: '근육고양이봇',
                  uid: 'bot-01',
                  authUid: 'bot-01',
                  timestamp: new Date(),
                  text: "",
                  type: 'text',
                  products: parsedProducts,
                  productDisplayMode: data.productDisplayMode || 'price'
                }]);
                activateListeningMode();
              }
            } else if (data && data.needsAnswer !== false && data.answer && data.answer.trim()) {
              const botMsg = {
                id: (Date.now() + 1).toString(),
                sender: '근육고양이봇',
                uid: 'bot-01',
                authUid: 'bot-01',
                timestamp: new Date(),
                text: data.answer.trim(),
                type: 'text'
              };
              setMessages(prev => [...prev, botMsg]);
              activateListeningMode();
            }
          }
        } catch (error) {
          console.error("Error calling /answer API in test:", error);
        }
        return;
      }
    }
  };

  const clearMessages = () => {
    setMessages(INITIAL_MESSAGES);
  };

  const formatTime = (date) => {
    const hours = date.getHours();
    const minutes = date.getMinutes();
    const ampm = hours >= 12 ? '오후' : '오전';
    const displayHours = hours % 12 === 0 ? 12 : hours % 12;
    const displayMinutes = minutes < 10 ? `0${minutes}` : minutes;
    return `${ampm} ${displayHours}:${displayMinutes}`;
  };

  return (
    <div className="flex flex-col h-screen w-full bg-[#b2c7dc] overflow-hidden">
      {/* Simulation Banner */}
      <div className="bg-yellow-500 text-yellow-950 text-[10px] font-bold py-0.5 px-2 flex items-center justify-center gap-2 uppercase tracking-widest z-50">
        <Monitor size={10} /> Local Simulation Mode - No Data Persistence
      </div>

      <div className="flex flex-1 overflow-hidden relative">
        {/* Main Chat Area */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Header (Same as real UI) */}
          <header className="p-4 border-b bg-white flex items-center justify-between shadow-sm z-10">
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-gray-800">근육고양이 채팅방</h1>
              <Badge variant="outline" className="text-[10px] py-0 px-1 border-blue-200 text-blue-500">TEST</Badge>
            </div>
            <div className="flex items-center gap-4">
              {activeUser.uid === 'owner' && (
                <Button onClick={() => setIsBotActive(!isBotActive)} variant="outline" size="sm" className="h-8">
                  {isBotActive ? '봇 ON' : '봇 OFF'}
                </Button>
              )}
              <p className="text-sm text-gray-500 hidden sm:block">
                <span className="font-semibold">{activeUser.displayName}</span>
                ({activeUser.uid === 'owner' ? '사장' : '고객'})님
              </p>
              <Avatar className="size-8">
                <AvatarImage src={activeUser.photoURL} alt={activeUser.displayName} />
                <AvatarFallback>{activeUser?.displayName?.charAt(0) || '?'}</AvatarFallback>
              </Avatar>
            </div>
          </header>

          {/* Messages Area */}
          <ScrollArea ref={scrollViewportRef} className="flex-1 min-h-0 p-4 bg-[#b2c7dc]">
            <div className="space-y-4 max-w-3xl mx-auto">
              {messages.map((msg, index) => {
                const isMyMessage = msg.authUid === activeUser.authUid;
                const showAvatar = index === 0 || messages[index - 1].authUid !== msg.authUid;
                const isBot = msg.uid === 'bot-01';
                const isOwner = msg.uid === 'owner';

                return (
                  <div key={msg.id} className={cn('flex gap-2', isMyMessage ? 'justify-end' : 'justify-start')}>
                    {!isMyMessage && showAvatar && (
                      <Avatar className={cn("mt-1 flex-shrink-0", isBot ? "size-10 border-2 border-yellow-400" : "size-8")}>
                        <AvatarImage src={isBot ? "/images/nyanya.jpg" : msg.photoURL || "/images/icon.png"} />
                        <AvatarFallback>{msg.sender?.charAt(0) || '?'}</AvatarFallback>
                      </Avatar>
                    )}
                    {(!isMyMessage && !showAvatar) && <div className="w-8 flex-shrink-0" />}

                    <div className={cn("flex flex-col gap-1 max-w-[80%] sm:max-w-[70%]", isMyMessage ? "items-end" : "items-start")}>
                      {!isMyMessage && showAvatar && (
                        <span className={cn("text-xs text-gray-600 ml-1", isBot && "text-blue-700 font-bold")}>
                          {msg.sender}
                        </span>
                      )}
                      <div className={cn("flex items-end gap-1", isMyMessage ? "flex-row-reverse" : "flex-row")}>
                        {msg.type === "animated-emoticon" && msg.emoticonSrc ? (
                          <AnimatedSpriteEmoticon
                            src={msg.emoticonSrc}
                            cols={4}
                            rows={2}
                            fps={8}
                            className="w-24 h-24"
                          />
                        ) : (
                          <Card className={cn(
                            'w-fit p-3 rounded-xl break-words whitespace-pre-wrap text-base border-none shadow-sm',
                            isMyMessage ? 'bg-[#ffe812] text-gray-900 rounded-br-sm' : 'bg-white text-gray-900 rounded-bl-sm'
                          )}>
                            {msg.imageUrl && (
                              <img src={msg.imageUrl} alt="attached" className="max-w-[200px] mb-1 rounded border border-gray-100 object-cover block" />
                            )}
                            {msg.text && <div className={cn("leading-snug", msg.products && "mb-3 font-semibold")}>{renderMessageText(msg.text)}</div>}

                          {msg.products && Array.isArray(msg.products) && (
                            <div className="mt-2 overflow-x-auto rounded-lg border border-gray-100 bg-white shadow-sm overflow-hidden">
                              <table className="w-full text-xs text-left border-collapse">
                                <thead className="bg-gray-50 text-gray-600 font-bold border-b border-gray-100">
                                  <tr>
                                    <th className="px-2 py-1.5 whitespace-nowrap">품명</th>
                                    {msg.productDisplayMode === 'barcode' ? (
                                      <th className="px-2 py-1.5 whitespace-nowrap text-center">바코드</th>
                                    ) : (
                                      <>
                                        <th className="px-2 py-1.5 whitespace-nowrap">가격</th>
                                        <th className="px-2 py-1.5 whitespace-nowrap text-center">바코드</th>
                                      </>
                                    )}
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                  {msg.products.map((p, idx) => (
                                    <tr key={idx} className="hover:bg-gray-50/50 transition-colors">
                                      <td className="px-2 py-2 font-medium text-gray-800">{p.name}</td>
                                      {msg.productDisplayMode === 'barcode' ? (
                                        <td className="px-2 py-2 text-center">
                                          {p.barcode ? (
                                            <img
                                              src={`https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(p.barcode)}`}
                                              alt={`${p.name} 바코드`}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setSelectedImageUrl(`https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(p.barcode)}`);
                                              }}
                                              className="w-16 h-16 mx-auto object-contain cursor-pointer hover:opacity-80 transition-opacity"
                                            />
                                          ) : (
                                            <span className="text-gray-400">-</span>
                                          )}
                                        </td>
                                      ) : (
                                        <>
                                          <td className="px-2 py-2 text-blue-600 font-bold">{p.price}</td>
                                          <td className="px-2 py-2 text-center text-zinc-900">
                                            <button
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${p.barcode}`;
                                                setSelectedImageUrl(qrCodeUrl); // 이미지 모달로 QR코드 표시
                                              }}
                                              className="text-[10px] bg-gray-100 hover:bg-gray-200 text-gray-600 px-2 py-1 rounded border border-zinc-200 font-bold transition-colors"
                                            >
                                              바코드
                                            </button>
                                          </td>
                                        </>
                                      )}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                        </Card>
                        )}
                        <span className="text-[10px] text-gray-500 mb-1" suppressHydrationWarning>{formatTime(msg.timestamp)}</span>
                      </div>
                    </div>

                    {isMyMessage && showAvatar && (
                      <Avatar className="mt-1 flex-shrink-0 size-8">
                        <AvatarImage src={activeUser.photoURL} />
                        <AvatarFallback>{activeUser?.displayName?.charAt(0) || '?'}</AvatarFallback>
                      </Avatar>
                    )}
                    {(isMyMessage && !showAvatar) && <div className="w-8 flex-shrink-0" />}
                  </div>
                );
              })}
            </div>
          </ScrollArea>

          {/* Input Area */}
          <div className="p-3 border-t bg-gray-100 sticky bottom-0">
            <div className="max-w-3xl mx-auto flex items-center gap-2">
              <Button variant="ghost" size="icon" className="rounded-full size-10">
                <Camera className="size-5 text-gray-600" />
              </Button>
              <div className="relative flex-1">
                <Textarea
                  ref={inputRef}
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  placeholder="메시지를 입력하세요..."
                  className="pr-12 resize-none rounded-xl border-gray-300 focus:ring-yellow-400 bg-white min-h-[40px] max-h-[100px]"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage(newMessage);
                    }
                  }}
                  rows={1}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setIsEmoticonPickerOpen((prev) => !prev)}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full size-8"
                >
                  <Smile className="size-5 text-gray-500" />
                </Button>
                {isEmoticonPickerOpen && (
                  <div className="absolute bottom-full right-0 mb-2 z-30">
                    <Card className="w-80 shadow-lg bg-white">
                      <Tabs defaultValue="test" className="w-full">
                        <TabsList className="grid w-full grid-cols-1">
                          <TabsTrigger value="test">test</TabsTrigger>
                        </TabsList>
                        <TabsContent value="test">
                          <ScrollArea className="h-64">
                            <div className="p-2 grid grid-cols-4 gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  const newMsg = {
                                    id: Date.now().toString(),
                                    text: "",
                                    emoticonSrc: "/images/animoji_test.png",
                                    sender: activeUser.displayName,
                                    uid: activeUser.uid,
                                    authUid: activeUser.authUid,
                                    timestamp: new Date(),
                                    type: "animated-emoticon",
                                  };
                                  setMessages((prev) => [...prev, newMsg]);
                                  setIsEmoticonPickerOpen(false);
                                }}
                                className="p-1 rounded-md hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring aspect-square flex items-center justify-center"
                                title="animoji"
                              >
                                <AnimatedSpriteEmoticon
                                  src="/images/animoji_test.png"
                                  cols={4}
                                  rows={2}
                                  fps={8}
                                  className="w-16 h-16"
                                />
                              </button>
                            </div>
                          </ScrollArea>
                        </TabsContent>
                      </Tabs>
                    </Card>
                  </div>
                )}
              </div>
              <Button
                onClick={() => handleSendMessage(newMessage)}
                className="rounded-xl px-4 py-2 bg-[#ffe812] text-gray-900 hover:bg-[#fdd800] border-none"
                disabled={!newMessage.trim()}
              >
                전송
              </Button>
            </div>
          </div>
        </div>

        {/* Developer / Control Sidebar */}
        {showConfig && (
          <aside className="w-80 border-l bg-zinc-900 text-zinc-100 p-6 flex flex-col gap-6 z-20 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold flex items-center gap-2 text-yellow-500">
                <Settings size={16} /> SIMULATION PANEL
              </h2>
              <Button variant="ghost" size="icon" className="size-6 text-zinc-500" onClick={() => setShowConfig(false)}>
                <Trash2 size={14} />
              </Button>
            </div>

            <div className="space-y-4">
              <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-tighter">Switch User Identity</label>
              <div className="grid grid-cols-1 gap-2">
                {Object.values(MOCK_USERS).map(user => (
                  <Button
                    key={user.uid}
                    variant="outline"
                    className={cn(
                      "justify-start gap-3 h-12 border-zinc-700 bg-zinc-800/50 hover:bg-zinc-800 text-left px-3",
                      activeUser.uid === user.uid && "border-yellow-500 ring-1 ring-yellow-500 bg-yellow-500/10 text-yellow-500"
                    )}
                    onClick={() => setActiveUser(user)}
                  >
                    <Avatar className="size-6">
                      <AvatarImage src={user.photoURL} />
                      <AvatarFallback>{user?.displayName?.charAt(0) || '?'}</AvatarFallback>
                    </Avatar>
                    <div className="flex flex-col">
                      <span className="text-xs font-bold leading-none">{user.displayName}</span>
                      <span className="text-[10px] text-zinc-500 leading-none mt-1">{user.role === 'owner' ? 'Owner' : 'Client'}</span>
                    </div>
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-tighter">Backend Target</label>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className={cn("h-8 text-xs border-zinc-700 bg-zinc-800/50 hover:bg-zinc-800", backendEnv === 'local' && "border-blue-500 ring-1 ring-blue-500 bg-blue-500/10 text-blue-500 text-white")}
                  onClick={() => setBackendEnv('local')}
                >
                  Local
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className={cn("h-8 text-xs border-zinc-700 bg-zinc-800/50 hover:bg-zinc-800", backendEnv === 'server' && "border-blue-500 ring-1 ring-blue-500 bg-blue-500/10 text-blue-500 text-white")}
                  onClick={() => setBackendEnv('server')}
                >
                  Server
                </Button>
              </div>
              <div className="text-[9px] text-zinc-500 font-mono bg-zinc-950 p-2 rounded border border-zinc-800">
                {backendEnv === 'local' ? 'http://localhost:8787/api' : 'https://musclecat-hono.musclecat.workers.dev/api'}
              </div>
            </div>

            <div className="space-y-4">
              <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-tighter">Bot Behavior</label>
              <div className="p-3 bg-zinc-950 rounded-lg border border-zinc-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bot size={14} className={isBotActive ? "text-emerald-500" : "text-zinc-600"} />
                  <span className="text-xs">AI Auto-Reply</span>
                </div>
                <Button
                  size="sm"
                  variant={isBotActive ? "default" : "secondary"}
                  className={cn("h-6 text-[10px] px-2", isBotActive ? "bg-emerald-600" : "")}
                  onClick={() => setIsBotActive(!isBotActive)}
                >
                  {isBotActive ? 'ACTIVE' : 'DISABLED'}
                </Button>
              </div>
            </div>

            {/* API Logs */}
            {apiLog && (
              <div className="space-y-4 px-1">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-bold text-zinc-500 uppercase">API Details</label>
                  <span className="text-[9px] text-emerald-500 font-mono">{apiLog.timestamp}</span>
                </div>
                <div className="bg-zinc-950 rounded-xl border border-zinc-800 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2 overflow-hidden border-b border-zinc-900 pb-2">
                    <span className="text-[10px] font-bold text-emerald-400 font-mono">POST</span>
                    <span className="text-[9px] text-zinc-500 font-mono truncate">{apiLog.url}</span>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[8px] text-zinc-600 font-bold uppercase">Payload</span>
                    <pre className="text-[9px] text-zinc-400 font-mono bg-zinc-900/50 p-2 rounded break-all whitespace-pre-wrap">
                      {JSON.stringify(apiLog.request, null, 2)}
                    </pre>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[8px] text-zinc-600 font-bold uppercase">Response ({apiLog.status})</span>
                    <pre className="text-[9px] text-blue-400 font-mono bg-zinc-900/50 p-2 rounded break-all whitespace-pre-wrap max-h-[100px] overflow-y-auto">
                      {typeof apiLog.response === 'string' ? apiLog.response : JSON.stringify(apiLog.response, null, 2)}
                    </pre>
                  </div>
                </div>
              </div>
            )}


            <div className="mt-auto space-y-2">
              <Button
                variant="outline"
                className="w-full gap-2 border-zinc-800 text-zinc-400 hover:text-white"
                onClick={clearMessages}
              >
                <RotateCcw size={14} /> Reset Simulation
              </Button>
              <p className="text-[9px] text-zinc-600 text-center px-4">
                모든 상태는 로컬 메모리에만 유지되며 페이지 새로고침 시 초기화됩니다.
              </p>
            </div>
          </aside>
        )}

        {/* Floating Toggle for Sidebar */}
        {!showConfig && (
          <Button
            className="absolute top-20 right-4 size-10 rounded-full bg-zinc-900 border border-zinc-700 shadow-xl z-30"
            onClick={() => setShowConfig(true)}
          >
            <Settings size={18} />
          </Button>
        )}

        {/* 💡 이미지 모달 UI 추가 */}
        {selectedImageUrl && (
          <div
            className="fixed inset-0 bg-black/80 z-[100] flex items-center justify-center p-4"
            onClick={() => setSelectedImageUrl(null)}
          >
            <div className="relative max-w-full max-h-full">
              <img
                src={selectedImageUrl}
                alt="Enlarged"
                className="max-w-full max-h-[80vh] rounded-lg shadow-2xl bg-white p-4"
              />
              <Button
                variant="ghost"
                size="icon"
                className="absolute -top-12 right-0 text-white hover:bg-white/10"
                onClick={() => setSelectedImageUrl(null)}
              >
                <X className="size-8" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
