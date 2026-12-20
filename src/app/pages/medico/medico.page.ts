import { Component, OnInit, OnDestroy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AlertController, ToastController } from '@ionic/angular';
import { StudioPatient, PatientService } from '../../services/patient.service';
import { firstValueFrom, Subscription, Observable, combineLatest } from 'rxjs';
import { Doctor, DoctorService } from 'src/app/services/doctor.service';
import { AuthService, UserProfile } from 'src/app/services/auth.service';

function normalizeStudy(value: number | string | null | undefined): string {
  return String(value ?? '')
    .replace(/^Studio\s*/i, '')
    .trim();
}

function byAppointmentTime(a: StudioPatient, b: StudioPatient): number {
  return (a.appointment_time ?? '').localeCompare(b.appointment_time ?? '');
}

/** Studi selezionabili nella schermata medico (kiosk per studio). */
export const MEDICO_STUDIES: Array<{ value: string; label: string }> = [
  { value: '1', label: 'Studio 1' },
  { value: '2', label: 'Studio 2' },
  { value: '3', label: 'Studio 3' },
  { value: '4', label: 'Studio 4' },
  { value: '5', label: 'Studio 5' },
  { value: '6', label: 'Studio 6' },
  { value: 'Palestra', label: 'Palestra' },
];

export interface MedicoView {
  currentPatient: StudioPatient | null;
  nextPatient: StudioPatient | null;
  /** Pazienti odierni ancora da chiamare (in attesa e prenotati) del medico arrivato. */
  agendaPatients: StudioPatient[];
  /** Nome del medico arrivato oggi nello studio (null se nessuno è arrivato). */
  activeDoctorName: string | null;
}

/**
 * Calcola la schermata del medico: in ogni studio può esserci un solo medico
 * segnato "arrivato" oggi. Paziente in visita, prossimo in attesa e agenda
 * odierna sono limitati ai pazienti di quel medico; se nessun medico è
 * arrivato la schermata resta vuota.
 */
export function buildMedicoView(
  patients: StudioPatient[],
  doctors: Doctor[],
  studyId: number | string,
): MedicoView {
  const studyKey = normalizeStudy(studyId);
  const arrivedDoctor =
    doctors.find(
      (d) => d.arrived === true && normalizeStudy(d.study) === studyKey,
    ) || null;

  if (!arrivedDoctor) {
    return {
      currentPatient: null,
      nextPatient: null,
      agendaPatients: [],
      activeDoctorName: null,
    };
  }

  const studyList = patients.filter(
    (p) => p.assigned_doctor_id === arrivedDoctor.id,
  );
  const currentPatient =
    studyList.find((p) => p.status === 'in_visita') || null;
  const waiting = studyList
    .filter((p) => p.status === 'in_attesa')
    .sort(byAppointmentTime);
  const agendaPatients = studyList
    .filter((p) => p.status === 'in_attesa' || p.status === 'prenotato')
    .sort(byAppointmentTime);

  return {
    currentPatient,
    nextPatient: waiting.length ? waiting[0] : null,
    agendaPatients,
    activeDoctorName: arrivedDoctor.name,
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
  /** Agenda odierna dei pazienti ancora da chiamare del medico arrivato */
  agendaPatients: StudioPatient[] = [];
  /** Medico arrivato oggi nello studio */
  activeDoctorName: string | null = null;
  /** Chiamata in corso (disabilita il pulsante) */
  calling = false;
  myStudyId = '1';
  readonly studies = MEDICO_STUDIES;
  private sub?: Subscription;
  userProfile$!: Observable<UserProfile | null>;

  constructor(
    private route: ActivatedRoute,
    private patientService: PatientService,
    private doctorService: DoctorService,
    private alertCtrl: AlertController,
    private toastCtrl: ToastController,
    private authService: AuthService,
  ) {}

  ngOnInit() {
    // Sottoscrivi (via async pipe) al profilo
    this.userProfile$ = this.authService.profile$;

    // Studio: route /medico/:id se presente, altrimenti memoria del kiosk
    const fromRoute = normalizeStudy(this.route.snapshot.paramMap.get('id'));
    const fromStorage = normalizeStudy(localStorage.getItem('myStudyId'));
    const study = fromRoute || fromStorage;
    if (study && this.studies.some((s) => s.value === study)) {
      this.initForStudy(study);
    } else {
      // primo avvio: chiedi all'utente di selezionare
      this.selectStudy();
    }
  }

  ngOnDestroy() {
    this.sub?.unsubscribe();
  }

  /** Titolo leggibile dello studio corrente ("Studio 3" / "Palestra"). */
  get studyTitle(): string {
    if (!this.myStudyId) return 'Studio';
    return /^\d+$/.test(this.myStudyId)
      ? `Studio ${this.myStudyId}`
      : this.myStudyId;
  }

  private initForStudy(study: string) {
    this.myStudyId = study;
    localStorage.setItem('myStudyId', study);
    this.sub?.unsubscribe();

    // Join alla stanza corretta (autenticata)
    this.patientService.joinStudio(study);

    // Il backend invia l'agenda odierna del medico arrivato nello studio.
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

  async selectStudy() {
    const inputs = this.studies.map((s) => ({
      name: s.value,
      type: 'radio' as const,
      label: s.label,
      value: s.value,
      checked: s.value === this.myStudyId,
    }));

    const alert = await this.alertCtrl.create({
      header: 'Seleziona lo studio',
      inputs,
      buttons: [
        { text: 'Annulla', role: 'cancel' },
        {
          text: 'OK',
          handler: (val: string) => {
            if (!val) return false;
            this.initForStudy(val);
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  // ✅ versione a prova di race-condition
  async callNext() {
    if (!this.nextPatient || this.calling) return;

    // 1️⃣ Congela il paziente da chiamare prima di qualunque side-effect
    const patientToCall = this.nextPatient;
    this.calling = true;

    try {
      // 2️⃣ Cambia lo stato del paziente (attesa ➜ in_visita)
      await firstValueFrom(this.patientService.callPatient(patientToCall.id));

      // 3️⃣ Aggiorna last_patient con il nome "congelato" (non blocca la chiamata)
      if (patientToCall.assigned_doctor_id) {
        try {
          await firstValueFrom(
            this.doctorService.updateLastPatient(
              patientToCall.assigned_doctor_id,
              patientToCall.full_name,
            ),
          );
        } catch (err) {
          console.warn('Aggiornamento ultimo paziente non riuscito:', err);
        }
      }
      /* 4️⃣ Il subscribe alla lista pazienti aggiornerà currentPatient,
          nextPatient e agendaPatients senza race-condition */
    } catch (err: any) {
      console.error('Errore in callNext:', err);
      const message =
        err?.error?.error || err?.message || 'Chiamata non riuscita';
      await this.presentToast(message, 'danger');
    } finally {
      this.calling = false;
    }
  }

  private async presentToast(
    message: string,
    color: 'danger' | 'success' = 'danger',
  ) {
    const toast = await this.toastCtrl.create({
      message,
      color,
      duration: 3000,
      position: 'top',
    });
    await toast.present();
  }

  logout() {
    this.authService.logout();
  }
}
