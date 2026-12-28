import { useEffect, useRef } from 'react';
import { startGame } from './game/main.js';
import './game/game.css';

/**
 * «Небесный щит» — 3D авиа-экшен против гигантского монстра.
 * Весь игровой код находится в src/game (Three.js + Web Audio + Web Speech).
 */
export default function App() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const game = startGame(el);
    return () => game.dispose();
  }, []);

  return <div ref={ref} className="game-root" />;
}
