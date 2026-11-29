/**
 * CertificateFrame — scales the fixed 1123x794 certificate canvas down to
 * fit its container (mobile-first preview), keeping the A4 landscape ratio.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import "./certificates.css";

const CERT_WIDTH = 1123;
const CERT_HEIGHT = 794;

export function CertificateFrame({ children }: { children: ReactNode }) {
  const outerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const element = outerRef.current;
    if (!element) {
      return;
    }
    const update = () => {
      const width = element.clientWidth;
      setScale(width > 0 ? Math.min(1, width / CERT_WIDTH) : 1);
    };
    update();
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={outerRef}
      style={{ width: "100%", overflow: "hidden", borderRadius: 8, background: "#8b93a5" }}
    >
      <div
        style={{
          transform: `scale(${scale})`,
          transformOrigin: "top left",
          width: CERT_WIDTH,
          height: CERT_HEIGHT * scale,
        }}
      >
        {children}
      </div>
    </div>
  );
}
