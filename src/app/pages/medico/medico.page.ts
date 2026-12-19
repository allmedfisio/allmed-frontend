import { Component, OnInit, OnDestroy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AlertController } from '@ionic/angular';
import { StudioPatient, PatientService } from '../../services/patient.service';
import { firstValueFrom, Subscription, Observable, combineLatest } from 'rxjs';
import { Doctor, DoctorService } from 'src/app/services/doctor.service';
import { AuthService, UserProfile } from 'src/app/services/auth.service';

/** Minuti trascorsi dalla mezzanotte a Roma (0–1439). */
function romeMinutesOfDay(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Rome',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  // Alcune versioni ICU a mezzanotte restituiscono "24": normalizza a 0.
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return hour * 60 + minute;
}

function clockMinutes(value: string | null | undefined): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? '').trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

/** Vero se il medico è nel proprio turno (senza orari resta visibile). */
export function isDoctorOnShift(
  doctor: Pick<Doctor, 'shift_start' | 'shift_end'>,
  now: Date = new Date(),
): boolean {
  const start = clockMinutes(doctor.shift_start);
  const end = clockMinutes(doctor.shift_end);
  if (start === null || end === null || start === end) return true;
  const current = romeMinutesOfDay(now);
  if (start < end) return current >= start && current < end;
  return current >= start || current < end;
}

function normalizeStudy(value: number | string | null | undefined): string {
  return String(value ?? '')
    .replace(/^Studio\s*/i, '')
    .trim();
}

function byAppointmentTime(a: StudioPatient, b: StudioPatient): number {
  return (a.appointment_time ?? '').localeCompare(b.appointment_time ?? '');
}

export interface MedicoView {
  currentPatient: StudioPatient | null;
  nextPatient: StudioPatient | null;
  /** Pazienti odierni ancora da chiamare (prenotati e in attesa). */
  agendaPatients: StudioPatient[];
  activeDoctorName: string | null;
}

/**
 * Calcola la schermata del medico: paziente in visita, prossimo in attesa e
 * agenda odierna dei pazienti mancanti, limitata ai medici in turno nello
 * studio richiesto.
 */
export function buildMedicoView(
  patients: StudioPatient[],
  doctors: Doctor[],
  studyId: number | string,
  now: Date = new Date(),
): MedicoView {
  const studyKey = normalizeStudy(studyId);
  const doctorsInStudy = doctors.filter(
    (d) => normalizeStudy(d.study) === studyKey,
  );
  const hasShiftInfo = doctorsInStudy.some(
    (d) => d.shift_start || d.shift_end,
  );
  const onShiftDoctors = doctorsInStudy.filter((d) =>
    isDoctorOnShift(d, now),
  );
  const visibleDoctors = hasShiftInfo ? onShiftDoctors : doctorsInStudy;
  const visibleIds = new Set(visibleDoctors.map((d) => d.id));

  const studyList = patients.filter(
    (p) => p.assigned_doctor_id && visibleIds.has(p.assigned_doctor_id),
  );

  const currentPatient =
    studyList.find((p) => p.status === 'in_visita') || null;
  const waiting = studyList
    .filter((p) => p.status === 'in_attesa')
    .sort(byAppointmentTime);
  const agendaPatients = studyList
    .filter(
      (p) => p.status === 'in_attesa' || p.status === 'prenotato',
    )
    .sort(byAppointmentTime);

  return {
    currentPatient,
    nextPatient: waiting.length ? waiting[0] : null,
    agendaPatients,
    activeDoctorName: onShiftDoctors.length
      ? onShiftDoctors.map((d) => d.name).join(', ')
      : !hasShiftInfo && doctorsInStudy.length
        ? doctorsInStudy.map((d) => d.name).join(', ')
        : null,
  };
}

@Component({
  selector: 'app-medico',
  templateUrl: './medico.page.html',
  styleUrls: ['./medico.page.scss'],
  standalone: false,
})
export class MedicoPage implements OnInit, OnDestroy {
  /** Paziente attualmente in visita */
  currentPatient: StudioPatient | null = null;
  /** Prossimo paziente in attesa */
  nextPatient: StudioPatient | null = null;
  /** Agenda odierna dei pazienti ancora da chiamare */
  agendaPatients: StudioPatient[] = [];
  /** Medico/i in turno nello studio */
  activeDoctorName: string | null = null;
  myStudyId!: number;
  private sub?: Subscription;
  userProfile$!: Observable<UserProfile | null>;

  constructor(
    private route: ActivatedRoute,
    private patientService: PatientService,
    private doctorService: DoctorService,
    private alertCtrl: AlertController,
    private authService: AuthService,
  ) {}

  ngOnInit() {
    // Sottoscrivi (via async pipe) al profilo
    this.userProfile$ = this.authService.profile$;
    //Recupera lo studio dalla route: /medico/:id
    this.myStudyId = Number(this.route.snapshot.paramMap.get('id'));

    const stored = this.normalizeStudy(localStorage.getItem('myStudyId'));
    if (/^\d+$/.test(stored)) {
      // già impostato (anche come "Studio 3"): normalizza e avvia
      localStorage.setItem('myStudyId', stored);
      this.initForStudy(Number(stored));
    } else {
      // primo avvio: chiedi allo user di selezionare
      this.selectStudy();
    }
  }

  ngOnDestroy() {
    this.sub?.unsubscribe();
  }

  private initForStudy(study: number) {
    this.myStudyId = study;

    // Join alla stanza corretta (autenticata)
    this.patientService.joinStudio(this.myStudyId);

    // Il backend invia l'agenda odierna del medico in turno nello studio.
    this.sub = combineLatest([
      this.patientService.studioPatients$,
      this.doctorService.doctors$,
    ]).subscribe(([patients, doctors]) => {
      const view = buildMedicoView(patients, doctors, this.myStudyId);
      this.currentPatient = view.currentPatient;
      this.nextPatient = view.nextPatient;
      this.agendaPatients = view.agendaPatients;
      this.activeDoctorName = view.activeDoctorName;
    });
  }

  trackByPatientId(_: number, patient: StudioPatient): string {
    return patient.id;
  }

  private normalizeStudy(value: number | string | null | undefined): string {
    return String(value ?? '')
      .replace(/^Studio\s*/i, '')
      .trim();
  }

  async selectStudy() {
    const inputs = Array.from({ length: 6 }, (_, i) => ({
      name: `${i + 1}`,
      type: 'radio' as const,
      label: `Studio ${i + 1}`,
      value: `${i + 1}`,
    }));

    const alert = await this.alertCtrl.create({
      header: 'Seleziona lo studio',
      inputs,
      buttons: [
        { text: 'Annulla', role: 'cancel' },
        {
          text: 'OK',
          handler: (val: string) => {
            localStorage.setItem('myStudyId', val);
            this.initForStudy(+val);
          },
        },
      ],
    });
    await alert.present();
  }

  // ✅ versione a prova di race-condition
  async callNext() {
    if (!this.nextPatient) return;

    // 1️⃣ Congela il paziente da chiamare prima di qualunque side-effect
    const patientToCall = this.nextPatient;

    try {
      // 2️⃣ Cambia lo stato del paziente (attesa ➜ in_visita)
      await firstValueFrom(this.patientService.callPatient(patientToCall.id));

      // 3️⃣ Usa assigned_doctor_id direttamente dal paziente
      if (patientToCall.assigned_doctor_id) {
        // 4️⃣ Aggiorna last_patient con il nome "congelato"
        await firstValueFrom(
          this.doctorService.updateLastPatient(
            patientToCall.assigned_doctor_id,
            patientToCall.full_name,
          ),
        );
      }
      /* 5️⃣ Il subscribe alla lista pazienti continuerà ad aggiornare
          currentPatient, nextPatient e agendaPatients senza race-condition */
    } catch (err) {
      console.error('Errore in callNext:', err);
    }
  }

  logout() {
    this.authService.logout();
  }

  /** Chiama il prossimo paziente in attesa
  callNext() {
    if (!this.nextPatient) return;

    // Chiama il paziente
    this.patientService
      .callPatient(this.nextPatient.id)
      .pipe(take(1))
      .subscribe({
        next: async () => {
          // Aggiorno il doctor cercandolo per studio
          const doctors = await firstValueFrom(this.doctorService.doctors$);
          const doc = doctors.find((d) => d.study === this.myStudyId);
          if (doc) {
            // 3️⃣ Aggiorna last_patient
            await firstValueFrom(
              this.doctorService.updateLastPatient(
                doc.id,
                this.currentPatient!.full_name
              )
            );
          }
          // verrà aggiornato via socket e il subscribe sopra ricalcolerà current/next
        },
        error: (err) => console.error('Errore in callPatient:', err),
      });
  } */
}
