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
 * all'orientamento dello schermo. La griglia riempie l'area visibile e
 * l'eventuale ultima riga incompleta viene centrata: nessuna scheda esce
 * dallo schermo e i nomi non vengono troncati.
 */
export function layoutColumns(
  count: number,
  width: number,
  height: number,
): number {
  if (count <= 1) return 1;
  const landscape = width >= height * 1.15;
  if (landscape) {
    if (count === 2) return 2;
    if (count === 3) return 3;
    if (count === 4) return 2;
    if (count <= 6) return 3;
    if (count <= 8) return 4;
    if (count === 9) return 3;
    if (count <= 12) return 4;
    const aspect = width / Math.max(height, 1);
    return Math.max(4, Math.ceil(Math.sqrt(count * aspect)));
  }
  if (count <= 3) return 1;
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
  private pendingFit = false;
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
    map(([rows, viewport]) => {
      const columns = layoutColumns(rows.length, viewport.width, viewport.height);
      return {
        rows,
        columns,
        rowCount: rows.length === 0 ? 1 : Math.ceil(rows.length / columns),
      };
    }),
    // ogni nuovo layout richiede un controllo di adattamento dei testi
    tap(() => (this.pendingFit = true)),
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
  }

  ngAfterViewInit(): void {
    // ricalcola dopo il caricamento dei font (Poppins cambia le metriche)
    const fonts = document.fonts;
    if (fonts?.ready) {
      fonts.ready.then(() => {
        this.pendingFit = true;
        this.fitAll();
      });
    }
  }

  ngAfterViewChecked(): void {
    if (!this.pendingFit) return;
    this.pendingFit = false;
    this.fitAll();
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
