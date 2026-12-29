import type { Sailing } from './sailing';
import { PROFILE_INFO, loadPrefs } from './hud';
import type { Profile } from './sim';

/** Ekran startowy: wybór asyst i wejście na jacht (Enter albo przycisk). */
export function showStart(sail: Sailing, go: () => void) {
  const touch = matchMedia('(pointer: coarse)').matches, cur = loadPrefs().profile ?? 'casual';
  const el = document.createElement('form'); el.className = 'start';
  el.innerHTML = `<div class="start-in"><h1>Rejs po Dąbiu</h1>
    <p>Szczecin w skali 1:1. Startujesz na otwartej wodzie na północ od Centrum Żeglarskiego.</p>
    <fieldset><legend>Ile ma pomagać jacht?</legend>${(Object.keys(PROFILE_INFO) as Profile[]).map((p) => `<label><input type="radio" name="profil" value="${p}"${p === cur ? ' checked' : ''}><span><b>${PROFILE_INFO[p][0]}</b>${PROFILE_INFO[p][1]}</span></label>`).join('')}</fieldset>
    <button type="submit">Wypłyń</button>
    <small>${touch ? 'Dotknij wody, aby tam popłynąć, albo użyj steru po lewej. Przeciągnij palcem, aby się rozejrzeć.' : 'Kliknij wodę, aby tam popłynąć. Ster: A i D albo strzałki. Szoty: W i S. T robi zwrot, C zmienia kamerę, O otwiera ustawienia.'}<br>PLAYABLE-02, wersja testowa. Fizyka tymczasowa, dno uproszczone.</small></div>`;
  document.body.appendChild(el);
  const btn = el.querySelector('button')!; btn.focus({ preventScroll: true });
  const start = () => {
    if (!el.isConnected) return;
    sail.setProfile((new FormData(el).get('profil') as Profile) ?? 'casual');
    (document.activeElement as HTMLElement | null)?.blur(); el.remove(); go();
  };
  el.addEventListener('submit', (e) => { e.preventDefault(); start(); });
  el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); start(); } });
}
