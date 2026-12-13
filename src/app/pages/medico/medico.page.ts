import { Component, OnInit, OnDestroy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AlertController } from '@ionic/angular';
import { StudioPatient, PatientService } from '../../services/patient.service';
import { firstValueFrom, Subscription, Observable, combineLatest } from 'rxjs';
import { DoctorService } from 'src/app/services/doctor.service';
import { AuthService, UserProfile } from 'src/app/services/auth.service';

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

    // Il backend invia solo i pazienti attivi dello studio richiesto.
    this.sub = combineLatest([
      this.patientService.studioPatients$,
      this.doctorService.doctors$,
    ]).subscribe(([patients, doctors]) => {
      // "Studio 3" (medico) e 3 (route) sono lo stesso studio.
      const myStudyKey = this.normalizeStudy(this.myStudyId);
      const doctorsInStudy = doctors.filter(
        (d) => this.normalizeStudy(d.study) === myStudyKey,
      );
      const doctorIds = doctorsInStudy.map((d) => d.id);

      // Filtra pazienti assegnati ai medici di questo studio
      const studyList = patients.filter(
        (p) => p.assigned_doctor_id && doctorIds.includes(p.assigned_doctor_id),
      );

      this.currentPatient =
        studyList.find((p) => p.status === 'in_visita') || null;
      const waiting = studyList
        .filter((p) => p.status === 'in_attesa')
        .sort((a, b) =>
          (a.appointment_time ?? '').localeCompare(
            b.appointment_time ?? '',
          ),
        );
      this.nextPatient = waiting.length ? waiting[0] : null;
    });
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
          currentPatient e nextPatient senza ulteriori race-condition */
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
