// Точка входа игры: создаёт экземпляр Game внутри переданного контейнера.
import { Game } from './game.js';

export function startGame(container) {
  const game = new Game(container);
  window.__game = game; // удобно для отладки из консоли
  return { dispose: () => game.dispose() };
}
