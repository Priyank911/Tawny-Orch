import { useEffect, useRef, useState } from 'react';
import type { Team } from '../../shared/team';
import { fitView, hitTest, Renderer, type View } from './render';
import { World, type Bubble, type Order } from './world';

export interface Speech { memberId: string; text: string; tone: Bubble['tone']; seconds: number; key: number }

interface Props {
  team: Team | null;
  orders: Map<string, Order>;
  speech?: Speech[];
  /** Counts up each time the office has something to celebrate. */
  party?: number;
  selected?: string;
  onSelect?(memberId: string): void;
  /** Space covered by menus, in CSS pixels. */
  barTop?: number;
  barBottom?: number;
  zoom?: number;
  names?: boolean;
  label: string;
}

const calmQuery = '(prefers-reduced-motion: reduce)';
/** Between steps the picture only breathes, so it needs far fewer frames. */
const RESTING_FRAME_MS = 1000 / 14;

export function WorldCanvas(props: Props): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef(props);
  live.current = props;
  const game = useRef<{ world: World; hovered: string; view: View }>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d', { alpha: false });
    if (!canvas || !context) { setFailed(true); return undefined; }
    const calm = window.matchMedia(calmQuery).matches;
    const world = new World(calm);
    world.setTeam(live.current.team, live.current.orders, true);
    const renderer = new Renderer(context, calm);
    const state = { world, hovered: '', view: fitView(1, 1, 0, 0) };
    game.current = state;
    let frame = 0; let before = performance.now(); let drawn = 0; let errors = 0;

    const measure = (width: number, height: number): void => {
      canvas.width = Math.max(1, width); canvas.height = Math.max(1, height);
      drawn = 0;
    };
    const observer = new ResizeObserver(([entry]) => {
      const exact = entry.devicePixelContentBoxSize?.[0];
      if (exact) measure(exact.inlineSize, exact.blockSize);
      else measure(Math.round(entry.contentRect.width * devicePixelRatio), Math.round(entry.contentRect.height * devicePixelRatio));
    });
    observer.observe(canvas, { box: 'device-pixel-content-box' });

    const loop = (now: number): void => {
      frame = requestAnimationFrame(loop);
      if (!world.busy && now - drawn < RESTING_FRAME_MS) return;
      const { barTop = 0, barBottom = 0, zoom = 0, selected = '', names = true } = live.current;
      const ratio = canvas.width / Math.max(1, canvas.clientWidth);
      state.view = fitView(canvas.width, canvas.height, barTop * ratio, barBottom * ratio, zoom);
      world.update((now - before) / 1000);
      before = now; drawn = now;
      try { renderer.draw(state.view, { world, hovered: state.hovered, selected, names }); errors = 0; }
      catch (error) {
        // One bad frame is skipped. A picture that never works is replaced by a message.
        errors += 1;
        if (errors > 20) { cancelAnimationFrame(frame); console.error(error); setFailed(true); }
      }
    };
    frame = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); game.current = undefined; };
  }, []);

  const { team, orders, party = 0, speech } = props;
  useEffect(() => { game.current?.world.setTeam(team, orders); }, [team, orders]);
  useEffect(() => { if (party) game.current?.world.celebrate(); }, [party]);
  const spoken = useRef(0);
  useEffect(() => {
    for (const line of speech ?? []) if (line.key > spoken.current) { spoken.current = line.key; game.current?.world.say(line.memberId, line.text, line.tone, line.seconds); }
  }, [speech]);

  const find = (event: React.MouseEvent<HTMLCanvasElement>): string => {
    const state = game.current; const canvas = canvasRef.current;
    if (!state || !canvas || !props.onSelect) return '';
    const box = canvas.getBoundingClientRect(); const ratio = canvas.width / Math.max(1, box.width);
    return hitTest(state.view, state.world, (event.clientX - box.left) * ratio, (event.clientY - box.top) * ratio);
  };

  if (failed) return <div className="world world-failed"><p>The office picture could not be drawn. Your team still works, and every task stays in the quest log.</p></div>;
  return (
    <canvas ref={canvasRef} className="world" role="img" aria-label={props.label}
      onMouseMove={(event) => {
        const hovered = find(event);
        if (game.current) game.current.hovered = hovered;
        event.currentTarget.classList.toggle('can-click', Boolean(hovered));
      }}
      onMouseLeave={() => { if (game.current) game.current.hovered = ''; }}
      onClick={(event) => { if (props.onSelect) props.onSelect(find(event)); }} />
  );
}
