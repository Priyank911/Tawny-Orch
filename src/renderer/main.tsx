import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/press-start-2p/400.css';
import '@fontsource/pixelify-sans/500.css';
import '@fontsource/pixelify-sans/600.css';
import { App } from './App';
import './style.css';

/** A drawing or menu mistake must never leave a person with a blank screen. */
class Safety extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } { return { failed: true }; }
  componentDidCatch(error: unknown): void { console.error(error); }
  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return <main className="crashed"><h1>The office tripped over a cable</h1><p>Your files and tasks are safe. The team keeps working in the background.</p><button type="button" className="button main big" onClick={() => location.reload()}>Reopen the office</button></main>;
  }
}

const root = createRoot(document.getElementById('root')!);
const start = (): void => root.render(<Safety><App /></Safety>);
// The office draws its own words, so its font has to be ready first. Never wait long for it.
void Promise.race([document.fonts.load('500 16px "Tawny Digits", "Pixelify Sans"', 'A5'), new Promise((done) => setTimeout(done, 1500))]).then(start, start);
