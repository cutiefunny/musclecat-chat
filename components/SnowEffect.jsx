"use client";

import React, { useEffect, useRef } from "react";

/**
 * 채팅창 배경에 눈 내리는 효과를 렌더링하는 캔버스 컴포넌트
 */
export default function SnowEffect() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animationFrameId;
    let width = (canvas.width = canvas.parentElement?.clientWidth || window.innerWidth);
    let height = (canvas.height = canvas.parentElement?.clientHeight || window.innerHeight);

    const handleResize = () => {
      if (!canvas || !canvas.parentElement) return;
      width = canvas.width = canvas.parentElement.clientWidth;
      height = canvas.height = canvas.parentElement.clientHeight;
    };

    window.addEventListener("resize", handleResize);

    const flakeCount = 60;
    const flakes = Array.from({ length: flakeCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: Math.random() * 3 + 1.5,
      d: Math.random() * 0.8 + 0.4,
      swing: Math.random() * Math.PI * 2,
      swingSpeed: Math.random() * 0.02 + 0.01,
      opacity: Math.random() * 0.5 + 0.4,
    }));

    const render = () => {
      ctx.clearRect(0, 0, width, height);

      for (const flake of flakes) {
        ctx.beginPath();
        ctx.fillStyle = `rgba(255, 255, 255, ${flake.opacity})`;
        ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
        ctx.fill();

        flake.swing += flake.swingSpeed;
        flake.y += flake.d;
        flake.x += Math.sin(flake.swing) * 0.5;

        if (flake.y > height + flake.r) {
          flake.y = -flake.r;
          flake.x = Math.random() * width;
        }
        if (flake.x > width + flake.r) {
          flake.x = -flake.r;
        } else if (flake.x < -flake.r) {
          flake.x = width + flake.r;
        }
      }

      animationFrameId = requestAnimationFrame(render);
    };

    render();

    return () => {
      window.removeEventListener("resize", handleResize);
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 h-full w-full z-0"
      aria-hidden="true"
    />
  );
}
