"use client";

import { memo } from "react";
import { cn } from "@/lib/cn";
import type { FaceState } from "./face-machine";

type Palette = {
  stroke: string;
  soft: string;
  iris: string;
  glow: string;
  brow: string;
  cheek: string;
  tongue: string;
};

/** Brand palette (the university logo purple); values live in globals.css so light/dark can differ. */
const PURPLE: Palette = {
  stroke: "var(--face-stroke)",
  soft: "var(--face-soft)",
  iris: "var(--face-iris)",
  glow: "var(--face-glow)",
  brow: "var(--face-brow)",
  cheek: "var(--face-cheek)",
  tongue: "var(--face-tongue)",
};

const AMBER: Palette = {
  stroke: "#d97706",
  soft: "#fde9c0",
  iris: "#5a2d05",
  glow: "#f59e0b",
  brow: "#f0a53a",
  cheek: "#f4b85a",
  tongue: "#f6b960",
};

const RED: Palette = {
  stroke: "#dc2626",
  soft: "#fcd5d5",
  iris: "#5a0a12",
  glow: "#ef4444",
  brow: "#ee5a5a",
  cheek: "#f28b8b",
  tongue: "#f08a8a",
};

const GREY: Palette = {
  stroke: "#8b87a0",
  soft: "#e4e2ec",
  iris: "#55516a",
  glow: "#8b87a0",
  brow: "#aaa6bd",
  cheek: "#c3c0d0",
  tongue: "#bdbacb",
};

function paletteFor(state: FaceState): Palette {
  switch (state) {
    case "WARNING":
      return AMBER;
    case "ERROR":
      return RED;
    case "OFFLINE":
      return GREY;
    default:
      return PURPLE;
  }
}

/** The right-hand brow is the left one reflected about x = 766. */
const MIRROR = "translate(1532 0) scale(-1 1)";

const BROW_PATH =
  "M232 303 C262 248 332 191 436 187 C492 186 541 206 560 232 C566 246 553 255 543 250 C482 232 420 232 361 250 C312 265 272 296 246 315 C238 319 228 312 232 303 Z";

const MOUTH_PATH = "M613 670 C700 678 836 678 922 670 C916 748 856 834 768 834 C680 834 618 750 613 670 Z";

const TONGUE_PATH =
  "M652 770 C688 734 728 726 768 726 C810 726 850 738 882 772 C852 812 812 828 768 828 C722 828 684 808 652 770 Z";

/**
 * RobotFace — the robot's animated face: purple anime-style eyes, brows, cheek marks and a smile.
 *
 * Every visual change is driven by the `state` prop (a pure function of real platform
 * events, see face-machine.ts). Motion respects the global reduced-motion rules.
 */
export const RobotFace = memo(function RobotFace({
  state,
  size = 1000,
  className,
  title,
}: {
  state: FaceState;
  /** Rendered width in px (height follows the face's aspect ratio). */
  size?: number;
  className?: string;
  /** Optional accessible label; defaults to the state name. */
  title?: string;
}) {
  const p = paletteFor(state);
  const happy = state === "GREETING" || state === "SUCCESS";

  const css: Record<string, string> = {
    "--f-stroke": p.stroke,
    "--f-soft": p.soft,
    "--f-iris": p.iris,
    "--f-glow": p.glow,
    "--f-brow": p.brow,
    "--f-cheek": p.cheek,
    "--f-tongue": p.tongue,
  };

  const eye = (uid: "l" | "r", cx: number, irisCx: number, bigX: number, smallX: number, smallY: number, smallR: number) => (
    <g className="rf-eye" data-eye={uid}>
      {happy ? (
        <path d={`M${cx - 110} 520 Q${cx} 380 ${cx + 110} 520`} fill="none" stroke="var(--f-stroke)" strokeWidth="26" strokeLinecap="round" />
      ) : (
        <>
          <ellipse cx={cx} cy="480" rx="170" ry="162" fill="var(--f-soft)" stroke="var(--f-stroke)" strokeWidth="14" />
          <ellipse cx={cx + (uid === "l" ? -2 : 2)} cy="482" rx="158" ry="150" fill="none" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="3" />
          <g className="rf-iris">
            <ellipse cx={irisCx} cy="477" rx="123" ry="125" fill={`url(#rf-iris-${uid})`} />
            <circle cx={bigX} cy="428" r="44" fill="#ffffff" />
            <circle cx={smallX} cy={smallY} r={smallR} fill="#ffffff" />
          </g>
        </>
      )}
    </g>
  );

  const gradient = (uid: "l" | "r", cx: number) => (
    <radialGradient id={`rf-iris-${uid}`} cx={cx} cy="440" r="140" gradientUnits="userSpaceOnUse">
      <stop offset="0%" style={{ stopColor: "var(--f-iris)" }} />
      <stop offset="72%" style={{ stopColor: "var(--f-iris)" }} />
      <stop offset="100%" style={{ stopColor: "var(--f-glow)" }} />
    </radialGradient>
  );

  return (
    <svg
      viewBox="140 130 1256 770"
      width={size}
      height={Math.round(size * (770 / 1256))}
      role="img"
      aria-label={title ?? `Robot face: ${state.toLowerCase()}`}
      className={cn("rf select-none", className)}
      data-state={state.toLowerCase()}
      style={css}
    >
      <defs>
        {gradient("l", 466)}
        {gradient("r", 1066)}
        <clipPath id="rf-mouth-clip">
          <path d={MOUTH_PATH} />
        </clipPath>
        <style>{`
          .rf * { transform-box: fill-box; transform-origin: center; }
          .rf g[transform] { transform-box: view-box; transform-origin: 0 0; }
          @keyframes rf-blink { 0%, 93%, 100% { transform: scaleY(1); } 96% { transform: scaleY(0.06); } }
          @keyframes rf-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
          @keyframes rf-gaze { 0%, 100% { transform: translate(0, 0); } 30% { transform: translate(-14px, 4px); } 65% { transform: translate(12px, -6px); } }
          @keyframes rf-look { 0%, 100% { transform: translate(-16px, 0); } 50% { transform: translate(16px, 0); } }
          @keyframes rf-think { 0%, 100% { transform: translate(14px, -16px); } 50% { transform: translate(20px, -20px); } }
          @keyframes rf-talk { 0%, 100% { transform: scaleY(0.5); } 30% { transform: scaleY(1.05); } 60% { transform: scaleY(0.7); } }
          @keyframes rf-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.05); } }
          @keyframes rf-scan { 0% { transform: translateY(-330px); opacity: 0; } 15% { opacity: 0.8; } 85% { opacity: 0.8; } 100% { transform: translateY(330px); opacity: 0; } }
          @keyframes rf-ring { 0% { transform: scale(0.95); opacity: 0.55; } 100% { transform: scale(1.35); opacity: 0; } }
          @keyframes rf-hop { 0%, 100% { transform: translateY(0); } 40% { transform: translateY(-16px); } }

          .rf-body { animation: rf-float 6s ease-in-out infinite; }
          .rf-eye { animation: rf-blink 5.5s ease-in-out infinite; }
          .rf-eye[data-eye="r"] { animation-delay: 0.04s; }
          .rf-iris { animation: rf-gaze 9s ease-in-out infinite; }

          [data-state="listening"] .rf-eye { animation: rf-blink 5.5s ease-in-out infinite, rf-pulse 1.6s ease-in-out infinite; }
          [data-state="listening"] .rf-iris { animation: none; }
          [data-state="listening"] .rf-brows { transform: translateY(-16px); }
          [data-state="listening"] .rf-mouth { transform: scale(0.78, 0.7); }

          [data-state="thinking"] .rf-iris { animation: rf-think 1.8s ease-in-out infinite; }
          [data-state="thinking"] .rf-brow-r { transform: translateY(-20px) rotate(-3deg); }
          [data-state="thinking"] .rf-mouth { transform: translateX(40px) scale(0.5, 0.45); }

          [data-state="speaking"] .rf-mouth { animation: rf-talk 0.55s ease-in-out infinite; transform-origin: 50% 0; }
          [data-state="speaking"] .rf-iris { animation: none; }

          [data-state="scanning"] .rf-iris { animation: rf-look 1.2s ease-in-out infinite; }
          [data-state="navigating"] .rf-iris { animation: rf-look 2.6s ease-in-out infinite; }
          [data-state="navigating"] .rf-eye { animation: rf-blink 5.5s ease-in-out infinite, rf-pulse 2.6s ease-in-out infinite; }

          [data-state="greeting"] .rf-body, [data-state="success"] .rf-body { animation: rf-hop 0.7s ease-out 2; }
          [data-state="greeting"] .rf-eye, [data-state="success"] .rf-eye { animation: none; }
          [data-state="greeting"] .rf-brows, [data-state="success"] .rf-brows { transform: translateY(-10px); }
          [data-state="greeting"] .rf-mouth, [data-state="success"] .rf-mouth { transform: scale(1.12, 1.1); }

          [data-state="warning"] .rf-brow-l { transform: translateY(6px) rotate(8deg); }
          [data-state="warning"] .rf-brow-r { transform: translateY(-18px) rotate(-6deg); }
          [data-state="warning"] .rf-mouth { transform: scale(0.8, 0.18); }
          [data-state="warning"] .rf-eye[data-eye="l"] { transform: scaleY(0.45); animation: none; }

          [data-state="error"] .rf-brow-l, [data-state="error"] .rf-brow-r { transform: translateY(10px) rotate(14deg); }
          [data-state="error"] .rf-mouth { transform: translateY(24px) scale(0.7, -0.45); }
          [data-state="error"] .rf-iris { animation: none; }
          [data-state="error"] .rf-body { animation: none; }

          [data-state="offline"] .rf-body { animation: none; }
          [data-state="offline"] .rf-eye { animation: none; transform: scaleY(0.16); }
          [data-state="offline"] .rf-brows { transform: translateY(40px); }
          [data-state="offline"] .rf-mouth { transform: scale(0.55, 0.06); }
          [data-state="offline"] .rf-iris { animation: none; }

          .rf-scanline { animation: rf-scan 1.6s linear infinite; }
          .rf-ring { animation: rf-ring 1.4s ease-out infinite; }
          .rf-ring[data-eye="r"] { animation-delay: 0.15s; }
          .rf-brows, .rf-brow-l, .rf-brow-r, .rf-mouth { transition: transform 0.35s ease; }
        `}</style>
      </defs>

      <g className="rf-body">
        {/* Brows */}
        <g className="rf-brows">
          <path className="rf-brow-l" d={BROW_PATH} fill="var(--f-brow)" />
          <g transform={MIRROR}>
            <path className="rf-brow-r" d={BROW_PATH} fill="var(--f-brow)" />
          </g>
        </g>

        {/* Listening / navigating halo */}
        {(state === "LISTENING" || state === "NAVIGATING") && (
          <>
            <ellipse className="rf-ring" data-eye="l" cx="438" cy="480" rx="176" ry="168" fill="none" stroke="var(--f-stroke)" strokeWidth="5" />
            <ellipse className="rf-ring" data-eye="r" cx="1094" cy="480" rx="176" ry="168" fill="none" stroke="var(--f-stroke)" strokeWidth="5" />
          </>
        )}

        {/* Eyes */}
        {eye("l", 438, 466, 512, 532, 505, 14)}
        {eye("r", 1094, 1066, 1018, 1090, 502, 17)}

        {/* Cheek marks */}
        <g stroke="var(--f-cheek)" strokeWidth="26" strokeLinecap="round" fill="none">
          <path d="M204 710 L238 660" />
          <path d="M273 710 L307 660" />
          <path d="M1213 710 L1247 660" />
          <path d="M1282 710 L1316 660" />
        </g>

        {/* Mouth */}
        <g className="rf-mouth">
          <g clipPath="url(#rf-mouth-clip)">
            <path d={TONGUE_PATH} fill="var(--f-tongue)" />
          </g>
          <path d={MOUTH_PATH} fill="none" stroke="var(--f-stroke)" strokeWidth="16" strokeLinejoin="round" />
        </g>

        {/* Scan line (SCANNING) */}
        {state === "SCANNING" && <rect className="rf-scanline" x="180" y="480" width="1170" height="8" rx="4" fill="var(--f-stroke)" />}
      </g>
    </svg>
  );
});
