"use client";

import React, { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * URL의 파일명이 ani_로 시작하는지 확인합니다 (타임스탬프 접두사 포함).
 */
export function isAnimatedEmoticonUrl(url) {
  if (!url || typeof url !== "string") return false;
  try {
    const cleanUrl = decodeURIComponent(url.split("?")[0]);
    const fileName = cleanUrl.split("/").pop() || "";
    return fileName.startsWith("ani_") || /^\d+_ani_/.test(fileName);
  } catch {
    return false;
  }
}

/**
 * 4열 2행(기본 8프레임) 스프라이트 시트를 애니메이션으로 재생하는 이모티콘 컴포넌트
 */
export default function AnimatedSpriteEmoticon({
  src = "/images/animoji_test.png",
  cols = 4,
  rows = 2,
  fps = 8,
  lastFrameDurationMs = 1000,
  initialLoops = 2,
  staticLastFrame = false,
  className,
  alt = "animated emoticon",
  onClick,
}) {
  const totalFrames = cols * rows;
  const [frame, setFrame] = useState(staticLastFrame ? totalFrames - 1 : 0);
  const [remainingLoops, setRemainingLoops] = useState(staticLastFrame ? 0 : initialLoops);
  const [isPlaying, setIsPlaying] = useState(!staticLastFrame && initialLoops > 0);

  useEffect(() => {
    if (!isPlaying) return;

    const isLastFrame = frame === totalFrames - 1;
    if (isLastFrame && remainingLoops <= 1) {
      setIsPlaying(false);
      setRemainingLoops(0);
      return;
    }

    const delay = isLastFrame ? lastFrameDurationMs : 1000 / fps;
    const timer = setTimeout(() => {
      if (isLastFrame) {
        setRemainingLoops((prev) => prev - 1);
        setFrame(0);
      } else {
        setFrame((prev) => prev + 1);
      }
    }, delay);

    return () => clearTimeout(timer);
  }, [isPlaying, frame, remainingLoops, totalFrames, fps, lastFrameDurationMs]);

  const handleClick = (e) => {
    if (!staticLastFrame && !isPlaying) {
      setFrame(0);
      setRemainingLoops(1);
      setIsPlaying(true);
    }
    if (onClick) {
      onClick(e);
    }
  };

  const col = frame % cols;
  const row = Math.floor(frame / cols);
  const xPos = cols > 1 ? (col / (cols - 1)) * 100 : 0;
  const yPos = rows > 1 ? (row / (rows - 1)) * 100 : 0;

  return (
    <div
      role="img"
      aria-label={alt}
      onClick={handleClick}
      className={cn("inline-block select-none cursor-pointer", className)}
      style={{
        backgroundImage: `url(${src})`,
        backgroundSize: `${cols * 100}% ${rows * 100}%`,
        backgroundPosition: `${xPos}% ${yPos}%`,
        backgroundRepeat: "no-repeat",
      }}
    />
  );
}
