import { useEffect, useRef, useState } from "react";
import { mulberry32 } from "../../lib/random";

const rand = mulberry32(20261129);
const DUST = Array.from({ length: 14 }, () => ({
  x: rand() * 100,
  y: rand() * 40,
  r: 0.6 + rand() * 1,
  dur: 9 + rand() * 9,
  delay: -rand() * 18,
  o: 0.35 + rand() * 0.4,
}));
const SEEDS = Array.from({ length: 7 }, (_, i) => ({
  top: 8 + rand() * 46,
  dur: 15 + rand() * 10,
  delay: -(i / 7) * 24 - rand() * 3,
  bob: 3 + rand() * 3,
  size: 18 + rand() * 14,
  spin: 5 + rand() * 6,
}));

/** One dandelion seed: a tiny achene, a beak, and a fluffy pappus. */
function Seed({ size }: { size: number }) {
  const rays = 22;
  return (
    <svg
      className="seed__svg"
      width={size}
      height={size * 1.4}
      viewBox="-20 -20 40 56"
      aria-hidden="true"
    >
      <g stroke="rgba(255,250,240,.9)" strokeWidth="0.55" strokeLinecap="round">
        {Array.from({ length: rays }, (_, i) => {
          // a shallow umbrella: rays fan upward from the top of the beak
          const a = Math.PI + (i / (rays - 1)) * Math.PI;
          const len = 15 + ((i * 7) % 4);
          return (
            <line
              key={i}
              x1="0"
              y1="0"
              x2={Math.cos(a) * len}
              y2={Math.sin(a) * len * 0.55 - 2}
            />
          );
        })}
      </g>
      <line
        x1="0"
        y1="0"
        x2="0"
        y2="26"
        stroke="rgba(255,245,230,.85)"
        strokeWidth="0.7"
      />
      <ellipse cx="0" cy="30" rx="1.3" ry="4" fill="#b98a52" />
    </svg>
  );
}

export function Scene({ paused }: { paused: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [videoReady, setVideoReady] = useState(false);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (paused) v.pause();
    else void v.play().catch(() => undefined);
  }, [paused]);

  return (
    <div className="scene scene--back" aria-hidden="true">
      <img className="scene__photo" src="/scene/ref.webp" alt="" />
      <video
        ref={video}
        className={`scene__video ${videoReady ? "is-ready" : ""}`}
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        poster="/scene/vid-poster.jpg"
        onCanPlay={() => setVideoReady(true)}
      >
        <source src="/scene/vid.mp4" type="video/mp4" />
      </video>
      <div className="scene__warmth" />
      <svg
        className="scene__dust"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
      >
        {DUST.map((d, i) => (
          <circle
            key={i}
            cx={d.x}
            cy={d.y}
            r={d.r * 0.12}
            fill="#fff"
            style={{
              opacity: d.o,
              animationDuration: `${d.dur}s`,
              animationDelay: `${d.delay}s`,
            }}
          />
        ))}
      </svg>
      <div className="scene__seeds">
        {SEEDS.map((s, i) => (
          <div
            key={i}
            className="seed"
            style={{
              top: `${s.top}%`,
              animationDuration: `${s.dur}s`,
              animationDelay: `${s.delay}s`,
            }}
          >
            <div
              className="seed__bob"
              style={{ animationDuration: `${s.bob}s` }}
            >
              <div
                className="seed__spin"
                style={{ animationDuration: `${s.spin}s` }}
              >
                <Seed size={s.size} />
              </div>
            </div>
          </div>
        ))}
      </div>
      <img className="scene__slab" src="/scene/slab.webp" alt="" />
    </div>
  );
}

/** Grass banks and the front strip, drawn over the books. */
export function SceneFront() {
  return (
    <div className="scene scene--front" aria-hidden="true">
      <img className="grass grass--left" src="/scene/grass-left.webp" alt="" />
      <img
        className="grass grass--right"
        src="/scene/grass-right.webp"
        alt=""
      />
      <img
        className="grass grass--front"
        src="/scene/grass-front.webp"
        alt=""
      />
    </div>
  );
}
