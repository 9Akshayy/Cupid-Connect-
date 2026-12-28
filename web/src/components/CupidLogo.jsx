import React from 'react';

export function CupidMark({ size = 38, className = '' }) {
  return (
    <div
      style={{ width: size, height: size }}
      className={`shrink-0 overflow-hidden rounded-[26%] shadow-md bg-white ${className}`}
    >
      <img
        src="/logo.jpg"
        alt="CupidConnect Logo"
        className="h-full w-full object-cover scale-[1.04]"
      />
    </div>
  );
}

export default function CupidLogo({ light = false, size = 40, showTagline = true }) {
  return (
    <div className="inline-flex items-center gap-2.5">
      <CupidMark size={size} />
      <div className="leading-tight text-left">
        <div
          className={`text-xl font-extrabold tracking-tight ${
            light ? 'text-white' : 'text-[#24145E]'
          }`}
        >
          Cupid<span className={light ? 'text-pink-300' : 'text-purple-600'}>Connect</span>
        </div>
        {showTagline && (
          <div
            className={`text-[10px] font-semibold tracking-wide ${
              light ? 'text-purple-200' : 'text-slate-500'
            }`}
          >
            Talk • Connect • Feel Special
          </div>
        )}
      </div>
    </div>
  );
}
