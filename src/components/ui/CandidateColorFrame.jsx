'use client';

import { useEffect, useState } from 'react';
import { dominantLogoColor } from '@/lib/logoColor';

export function useLogoColor(logoUrl) {
  const [result, setResult] = useState({ url: '', color: null, failed: false });

  useEffect(() => {
    if (!logoUrl) return undefined;
    let active = true;
    const image = new window.Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 48;
        canvas.height = 48;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('Canvas unavailable');
        context.drawImage(image, 0, 0, 48, 48);
        const color = dominantLogoColor(context.getImageData(0, 0, 48, 48).data);
        if (active) setResult({ url: logoUrl, color, failed: !color });
      } catch (error) {
        console.error('Unable to read candidate logo colour:', error);
        if (active) setResult({ url: logoUrl, color: null, failed: true });
      }
    };
    image.onerror = () => {
      if (active) setResult({ url: logoUrl, color: null, failed: true });
    };
    image.src = logoUrl;
    return () => { active = false; };
  }, [logoUrl]);

  const color = result.url === logoUrl ? result.color : null;
  const failed = result.url === logoUrl && result.failed;
  return { color, failed };
}

export default function CandidateColorFrame({ logoUrl, children, className = '' }) {
  const { color, failed } = useLogoColor(logoUrl);
  return (
    <div
      className={`overflow-hidden rounded-2xl border-4 ${color ? 'candidate-glow' : ''} ${className}`}
      style={{
        borderColor: color || '#64748b',
        backgroundColor: color || '#64748b',
        boxShadow: color ? `0 0 24px ${color}99, 0 0 8px ${color}cc` : undefined,
        '--candidate-color': color || '#64748b',
      }}
    >
      <div aria-hidden="true" className="h-3" />
      {children}
      {failed ? <p className="bg-white px-2 py-1 text-center text-xs text-slate-700">Logo colour unavailable</p> : null}
      <style jsx>{`
        @media (prefers-reduced-motion: no-preference) {
          .candidate-glow { animation: candidate-glow 3s ease-in-out infinite alternate; }
          @keyframes candidate-glow {
            from { box-shadow: 0 0 10px var(--candidate-color); }
            to { box-shadow: 0 0 30px var(--candidate-color); }
          }
        }
      `}</style>
    </div>
  );
}
