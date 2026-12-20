import {
  AfterViewChecked,
  AfterViewInit,
  Component,
  ElementRef,
  OnInit,
  OnDestroy,
  ViewChild,
} from '@angular/core';
import { PatientService } from 'src/app/services/patient.service';
import { DoctorService } from 'src/app/services/doctor.service';
import { combineLatest, fromEvent, Subscription } from 'rxjs';
import {
  distinctUntilChanged,
  map,
  pairwise,
  shareReplay,
  startWith,
  tap,
} from 'rxjs/operators';
import { highlight } from 'src/app/animations';

interface Row {
  study: number | string;
  studyLabel: string;
  studyNumber: string | null;
  id: string;
  doctorName: string;
  patientNumber: number | '-';
  numberDigits: number;
}

interface SalaView {
  rows: Row[];
  columns: number;
  rowCount: number;
  wide: boolean;
}

/** "Studio 2" -> { label: "Studio", number: "2" }; "Palestra" -> { label: "Palestra", number: null }. */
function parseStudy(value: number | string): {
  label: string;
  number: string | null;
} {
  const text = String(value ?? '').trim();
  const studio = /^studio\s+(.+)$/i.exec(text);
  if (studio) return { label: 'Studio', number: studio[1] };
  if (/^\d+$/.test(text)) return { label: 'Studio', number: text };
  return { label: text || 'N/A', number: null };
}

/**
 * Colonne della griglia sala d'attesa in base al numero di medici e
 * all'orientamento dello schermo.
 * - fino a 3 medici: una colonna (schede orizzontali a tutta larghezza);
 * - da 4 in su: griglia compatta come prima.
 * L'eventuale ultima riga incompleta viene centrata: nessuna scheda esce
 * dallo schermo e i nomi non vengono troncati.
 */
export function layoutColumns(
  count: number,
  width: number,
  height: number,
): number {
  if (count <= 3) return 1;
  const landscape = width >= height * 1.15;
  if (landscape) {
    if (count === 4) return 2;
    if (count <= 6) return 3;
    if (count <= 8) return 4;
    if (count === 9) return 3;
    if (count <= 12) return 4;
    const aspect = width / Math.max(height, 1);
    return Math.max(4, Math.ceil(Math.sqrt(count * aspect)));
  }
  if (count <= 8) return 2;
  if (count <= 12) return 3;
  const aspect = width / Math.max(height, 1);
  return Math.max(3, Math.ceil(Math.sqrt(count * aspect)));
}

@Component({
  selector: 'app-sala-attesa',
  templateUrl: './sala-attesa.page.html',
  styleUrls: ['./sala-attesa.page.scss'],
  standalone: false,
  animations: [highlight],
})
export class SalaAttesaPage
  implements OnInit, OnDestroy, AfterViewInit, AfterViewChecked
{
  unlocked = false;
  @ViewChild('grid') private gridRef?: ElementRef<HTMLElement>;
  /** ion-content: la sua altezza è l'area davvero visibile sotto l'header. */
  @ViewChild('content') private contentRef?: ElementRef<HTMLElement>;
  private currentView?: SalaView;
  private pendingFit = false;
  private resizeObserver?: ResizeObserver;
  private layoutFrame = 0;
  rows$ = combineLatest([
    this.doctorService.doctors$,
    this.patientService.salaPatients$,
  ]).pipe(
    map(([doctors, patients]) =>
      doctors
        // In sala d'attesa compaiono solo i medici segnati arrivati dalla
        // segreteria; gli altri restano visibili solo nella lista medici.
        .filter((d) => d.arrived === true)
        .sort((a, b) => {
          const aIsNum = typeof a.study === 'number';
          const bIsNum = typeof b.study === 'number';

          if (aIsNum && bIsNum) {
            // entrambi numeri
            return (a.study as number) - (b.study as number);
          } else if (aIsNum) {
            // solo a è numero → prima a
            return -1;
          } else if (bIsNum) {
            // solo b è numero → prima b
            return 1;
          } else {
            // entrambi stringhe → ordine alfabetico
            return String(a.study).localeCompare(String(b.study));
          }
        })
        //.sort((a, b) => a.study - b.study)  ordino i medici per studio
        .map<Row>((doc) => {
          // Paziente "in visita" per questo medico
          const curr = patients.find(
            (p) => p.assigned_doctor_id === doc.id && p.status === 'in_visita',
          );
          const patientNumber = curr?.assigned_number ?? '-';
          const { label, number } = parseStudy(doc.study);
          return {
            study: doc.study,
            studyLabel: label,
            studyNumber: number,
            id: doc.id,
            doctorName: doc.name,
            patientNumber,
            numberDigits:
              patientNumber === '-' ? 0 : String(patientNumber).length,
          };
        }),
    ),
    shareReplay(1),
  );

  /** Righe + layout calcolato per riempire lo schermo senza scroll. */
  view$ = combineLatest([
    this.rows$,
    fromEvent(window, 'resize').pipe(
      startWith(null),
      map(() => ({ width: window.innerWidth, height: window.innerHeight })),
    ),
  ]).pipe(
    map(([rows, viewport]): SalaView => {
      const columns = layoutColumns(rows.length, viewport.width, viewport.height);
      return {
        rows,
        columns,
        // Con un solo medico la scheda ha le stesse dimensioni di quando i
        // medici sono due (piena larghezza, metà altezza), centrata.
        rowCount:
          rows.length === 0
            ? 1
            : rows.length === 1
              ? 2
              : Math.ceil(rows.length / columns),
        // fino a 3 medici: schede orizzontali con tipografia dedicata
        wide: rows.length > 0 && rows.length <= 3,
      };
    }),
    // ogni nuovo layout richiede il ricalcolo delle misure e dei testi
    tap((view) => {
      this.currentView = view;
      this.pendingFit = true;
    }),
    shareReplay(1),
  );

  // per evidenziare la riga che cambia
  highlightedStudy: number | string | null = null;
  private sub = new Subscription();
  // Audio di notifica, istanziato e caricato una sola volta
  private notifyAudio = new Audio('assets/notify.mp3');

  constructor(
    private patientService: PatientService,
    private doctorService: DoctorService,
  ) {}

  ngOnInit() {
    // La sala riceve solo numeri e stato: nessun dato anagrafico.
    this.patientService.joinSala();

    // Preload: avvia il caricamento del file audio
    this.notifyAudio.load();

    // ogni volta che cambia lo snapshot dei pazienti...
    this.sub.add(
      combineLatest([
        this.patientService.salaPatients$,
        this.doctorService.doctors$,
      ])
        .pipe(
          // riduco al solo array di {doctorId, id}, con studio recuperato dal medico
          map(([patients, doctors]) =>
            patients
              .filter((p) => p.status === 'in_visita' && p.assigned_doctor_id)
              .map((p) => {
                const doctor = doctors.find(
                  (d) => d.id === p.assigned_doctor_id,
                );
                return {
                  doctorId: p.assigned_doctor_id,
                  study: doctor?.arrived ? doctor.study : undefined,
                  id: p.id,
                };
              })
              .filter((p) => p.study !== undefined) // rimuovi pazienti senza medico valido
              .sort((a, b) => {
                const aIsNum = typeof a.study === 'number';
                const bIsNum = typeof b.study === 'number';

                if (aIsNum && bIsNum) {
                  // entrambi numeri
                  return (a.study as number) - (b.study as number);
                } else if (aIsNum) {
                  // solo a è numero → prima a
                  return -1;
                } else if (bIsNum) {
                  // solo b è numero → prima b
                  return 1;
                } else {
                  // entrambi stringhe → ordine alfabetico
                  return String(a.study).localeCompare(String(b.study));
                }
              }),
          ),
          // emetto solo quando l'array cambia davvero
          distinctUntilChanged(
            (prev, curr) =>
              prev.length === curr.length &&
              prev.every(
                (x, i) =>
                  x.doctorId === curr[i].doctorId && x.id === curr[i].id,
              ),
          ),
          // voglio i valori a coppie [vecchio, nuovo]
          pairwise(),
        )
        .subscribe(([prev, curr]) => {
          // notifico solo i nuovi entrati in visita
          curr.forEach((p) => {
            if (!prev.find((x) => x.id === p.id)) {
              this.triggerNotification(p.study!);
            }
          });
        }),
    );
  }

  ngOnDestroy() {
    this.sub.unsubscribe();
    this.resizeObserver?.disconnect();
    if (this.layoutFrame) cancelAnimationFrame(this.layoutFrame);
  }

  ngAfterViewInit(): void {
    // ricalcola dopo il caricamento dei font (Poppins cambia le metriche)
    const fonts = document.fonts;
    if (fonts?.ready) {
      fonts.ready.then(() => this.scheduleLayout());
    }
    // ogni volta che l'area visibile cambia (finestra, zoom, rotazione)
    const host = this.contentRef?.nativeElement;
    if (host && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.scheduleLayout());
      this.resizeObserver.observe(host);
    }
  }

  ngAfterViewChecked(): void {
    if (!this.pendingFit) return;
    this.pendingFit = false;
    this.layoutGrid();
    this.fitAll();
  }

  /** Ricalcolo differito (un solo frame) di misure e adattamento testi. */
  private scheduleLayout(): void {
    if (this.layoutFrame) cancelAnimationFrame(this.layoutFrame);
    this.layoutFrame = requestAnimationFrame(() => {
      this.layoutFrame = 0;
      this.layoutGrid();
      this.fitAll();
    });
  }

  /**
   * Misura l'area realmente visibile (ion-content sotto l'header) e assegna
   * in pixel larghezza/altezza delle schede, padding e spaziatura: così
   * nessuna percentuale a catena può spingere le schede fuori schermo.
   * Fino a 3 medici: una colonna (schede orizzontali). Con 1 solo medico:
   * metà altezza, come quando sono in due.
   */
  private layoutGrid(): void {
    const grid = this.gridRef?.nativeElement;
    const host = this.contentRef?.nativeElement;
    const view = this.currentView;
    if (!grid || !host || !view) return;

    const rect = host.getBoundingClientRect();
    const sw = rect.width;
    const sh = rect.height;
    if (sw < 40 || sh < 40) return; // contenuto non ancora visibile

    grid.style.width = sw + 'px';
    grid.style.height = sh + 'px';

    const clamp = (v: number, min: number, max: number) =>
      Math.max(min, Math.min(max, v));
    const pad = Math.round(clamp(Math.min(sw * 0.015, sh * 0.036), 6, 22));
    const gap = Math.round(clamp(Math.min(sw * 0.0105, sh * 0.022), 5, 14));
    grid.style.setProperty('--pad', pad + 'px');
    grid.style.setProperty('--gap', gap + 'px');

    const n = view.rows.length;
    if (n === 0) return;

    const cols = view.columns;
    const sizeRows = view.rowCount;
    const availW = sw - 2 * pad;
    const availH = sh - 2 * pad;
    const cw = Math.max(
      1,
      Math.floor(((availW - (cols - 1) * gap) / cols - 0.5) * 100) / 100,
    );
    const ch = Math.max(
      1,
      Math.floor(((availH - (sizeRows - 1) * gap) / sizeRows - 0.5) * 100) / 100,
    );
    grid.style.setProperty('--cw', cw + 'px');
    grid.style.setProperty('--ch', ch + 'px');
  }

  /**
   * Adatta i testi di ogni scheda: prima prova con le misure naturali
   * (container query), poi riduce solo se necessario --fit (nome/Studio)
   * e --nfit (etichetta/numero) finché nulla viene ritagliato.
   */
  private fitAll(): void {
    const grid = this.gridRef?.nativeElement;
    if (!grid) return;
    const cards = Array.prototype.slice.call(
      grid.querySelectorAll('.doctor-card'),
    ) as HTMLElement[];
    if (!cards.length) return;

    cards.forEach((card) => {
      card.style.removeProperty('--fit');
      card.style.removeProperty('--nfit');
    });

    cards.forEach((card) => {
      if (this.docOverflow(card)) {
        let fit = 1;
        for (let i = 0; i < 18 && fit > 0.3; i++) {
          fit = Math.round((fit - 0.04) * 100) / 100;
          card.style.setProperty('--fit', String(fit));
          if (!this.docOverflow(card)) break;
        }
      }
      if (this.numOverflow(card)) {
        let nfit = 1;
        for (let j = 0; j < 18 && nfit > 0.3; j++) {
          nfit = Math.round((nfit - 0.04) * 100) / 100;
          card.style.setProperty('--nfit', String(nfit));
          if (!this.numOverflow(card)) break;
        }
      }
    });
  }

  private contentBox(el: HTMLElement): {
    left: number;
    right: number;
    top: number;
    bottom: number;
  } {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const px = (v: string) => parseFloat(v) || 0;
    return {
      left: r.left + px(cs.borderLeftWidth) + px(cs.paddingLeft),
      right: r.right - px(cs.borderRightWidth) - px(cs.paddingRight),
      top: r.top + px(cs.borderTopWidth) + px(cs.paddingTop),
      bottom: r.bottom - px(cs.borderBottomWidth) - px(cs.paddingBottom),
    };
  }

  private inside(
    r: DOMRect,
    box: { left: number; right: number; top: number; bottom: number },
    tol: number,
  ): boolean {
    return (
      r.left >= box.left - tol &&
      r.right <= box.right + tol &&
      r.top >= box.top - tol &&
      r.bottom <= box.bottom + tol
    );
  }

  private docOverflow(card: HTMLElement): boolean {
    const doc = card.querySelector<HTMLElement>('.doc');
    if (!doc) return false;
    const box = this.contentBox(doc);
    const els = doc.querySelectorAll<HTMLElement>('.name, .study');
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      if (!this.inside(el.getBoundingClientRect(), box, 0.75)) return true;
      if (el.scrollWidth > el.clientWidth + 1.5) return true;
    }
    return false;
  }

  private textOutside(val: HTMLElement): boolean {
    const range = document.createRange();
    range.selectNodeContents(val);
    const tr = range.getBoundingClientRect();
    if (!tr.width && !tr.height) return false;
    const vr = val.getBoundingClientRect();
    return (
      tr.left < vr.left + 1 ||
      tr.right > vr.right - 1 ||
      tr.top < vr.top + 1 ||
      tr.bottom > vr.bottom - 1
    );
  }

  private numOverflow(card: HTMLElement): boolean {
    const num = card.querySelector<HTMLElement>('.num');
    if (!num) return false;
    const box = this.contentBox(num);
    const els = num.querySelectorAll<HTMLElement>('.num-label, .num-val');
    for (let i = 0; i < els.length; i++) {
      if (!this.inside(els[i].getBoundingClientRect(), box, 0.75)) return true;
    }
    const val = card.querySelector<HTMLElement>('.num-val');
    if (!val) return false;
    if (val.scrollWidth > val.clientWidth + 1.5) return true;
    return this.textOutside(val);
  }

  unlockAudio() {
    this.notifyAudio
      .play()
      .then(() => {
        this.notifyAudio.pause();
        this.unlocked = true;
      })
      .catch((err) => console.warn('unlock failed', err));
  }

  private triggerNotification(study: number | string) {
    // evidenzio la riga
    this.highlightedStudy = study;
    setTimeout(() => (this.highlightedStudy = null), 1000);

    // reset del playback e riproduzione
    if (this.unlocked) {
      this.notifyAudio.currentTime = 0;
      this.notifyAudio.play().catch((err) => {
        // logga l’errore ma non blocca l’app
        console.warn('Impossibile riprodurre audio:', err);
      });
    }
  }

  // Helpers

  trackByRow(_: number, item: Row): string {
    return item.id; // ora un key univoco per riga
  }

  isNumber(value: any): boolean {
    // Per fare in modo di mostrare Studio se numero o solo la stringa se stringa
    // prova a convertirlo in numero e verifica che non sia NaN
    return !isNaN(Number(value));
  }
}
