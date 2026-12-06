import { useEffect, useState } from 'react';

export interface ViewportMetrics {
  width: number;
  height: number;
  offsetTop: number;
  offsetLeft: number;
}

function readViewportMetrics(): ViewportMetrics {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 800, offsetTop: 0, offsetLeft: 0 };
  }
  const vv = window.visualViewport;
  if (vv) {
    return {
      width: Math.round(vv.width),
      height: Math.round(vv.height),
      offsetTop: Math.round(vv.offsetTop),
      offsetLeft: Math.round(vv.offsetLeft),
    };
  }
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    offsetTop: 0,
    offsetLeft: 0,
  };
}

export function useViewportSize(): ViewportMetrics {
  const [metrics, setMetrics] = useState<ViewportMetrics>(readViewportMetrics);

  useEffect(() => {
    const update = () => {
      const next = readViewportMetrics();
      setMetrics((prev) =>
        prev.width === next.width &&
        prev.height === next.height &&
        prev.offsetTop === next.offsetTop &&
        prev.offsetLeft === next.offsetLeft
          ? prev
          : next
      );
    };

    window.addEventListener('resize', update, { passive: true });
    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', update, { passive: true });
      vv.addEventListener('scroll', update, { passive: true });
    }

    return () => {
      window.removeEventListener('resize', update);
      if (vv) {
        vv.removeEventListener('resize', update);
        vv.removeEventListener('scroll', update);
      }
    };
  }, []);

  return metrics;
}
