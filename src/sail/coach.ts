import { wrap180, NO_GO, type BoatState } from './sim';

/** Podpowiedzi dla początkujących (Casual): jedna krótka wskazówka naraz, znika po wykonaniu. Czyta stan, niczym nie steruje. */
type Ev = 'steer' | 'tack' | 'cam';
export class Coach {
  private i = 0; private t = 0; private stuck = 0; private done = new Set<Ev>(); on = true;
  constructor(private el: HTMLElement, private touch: boolean) {
    try { if (localStorage.getItem('regatta.coach') === '1') this.i = 9; } catch { /* bez zapisu */ }
    el.onclick = () => { this.i = 9; this.save(); this.show(null); };
  }
  event(e: Ev) { this.done.add(e); }
  restart() { this.i = 0; this.t = 0; this.done.clear(); }
  private save() { try { localStorage.setItem('regatta.coach', '1'); } catch { /* bez zapisu */ } }
  private show(t: string | null) { if (this.el.hidden !== !t) this.el.hidden = !t; if (t && this.el.textContent !== t) this.el.textContent = t; }
  /** Wywoływane ok. 10 razy na sekundę. */
  update(s: BoatState, dt: number) {
    if (!this.on) { this.show(null); return; }
    this.t += dt;
    // pomoc doraźna ma pierwszeństwo: jacht stoi dziobem do wiatru
    const twa = wrap180(s.windFrom - s.heading); this.stuck = !s.engine && Math.abs(twa) < NO_GO + 4 && s.v < 0.9 ? this.stuck + dt : 0;
    if (this.stuck > 3) { this.show(twa > 0 ? 'Stoisz pod wiatr. Skręć w lewo, aż żagle się wypełnią.' : 'Stoisz pod wiatr. Skręć w prawo, aż żagle się wypełnią.'); return; }
    const next = () => { this.i++; this.t = 0; this.done.clear(); if (this.i > 3) this.save(); };
    if (this.i === 0) { this.show(this.touch ? 'Dotknij wody tam, gdzie chcesz płynąć, albo przesuń ster.' : 'Kliknij wodę tam, gdzie chcesz płynąć, albo steruj A i D.'); if (this.done.has('steer') && this.t > 2.5) next(); }
    else if (this.i === 1) { this.show('Żagle ustawiają się same. Najszybciej płyniesz z wiatrem z boku, w czerwone pole na tarczy nie popłyniesz.'); if (this.t > 9) next(); }
    else if (this.i === 2) { this.show('Naciśnij „Zwrot”: jacht przejdzie na drugą stronę wiatru.'); if (this.done.has('tack') && this.t > 2) next(); }
    else if (this.i === 3) { this.show('Umiesz wszystko, czego trzeba. Wiatr i trudność zmienisz w Ustawieniach.'); if (this.t > 6) next(); }
    else this.show(null);
  }
}
