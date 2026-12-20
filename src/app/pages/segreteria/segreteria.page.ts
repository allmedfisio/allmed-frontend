import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Injector,
  OnInit,
  runInInjectionContext,
} from '@angular/core';
import {
  ModalController,
  ToastController,
  AlertController,
  MenuController,
} from '@ionic/angular';
import { AddPatientModalComponent } from 'src/app/add-patient-modal/add-patient-modal.component';
import { AddDoctorModalComponent } from 'src/app/add-doctor-modal/add-doctor-modal.component';
import { EditPatientModalComponent } from 'src/app/edit-patient-modal/edit-patient-modal.component';
import { Patient, PatientService } from 'src/app/services/patient.service';
import {
  Observable,
  take,
  firstValueFrom,
  Subscription,
  BehaviorSubject,
  combineLatest,
} from 'rxjs';
import { finalize, map, tap, filter } from 'rxjs/operators';
import { Doctor, DoctorService } from 'src/app/services/doctor.service';
import { AuthService, UserProfile } from 'src/app/services/auth.service';
import {
  TemplateService,
  TicketTemplate,
} from 'src/app/services/template.service';
import { VersionService } from 'src/app/services/version.service';
import { WhatsappService } from 'src/app/services/whatsapp.service';
import DOMPurify from 'dompurify';
import { DateFilterModalComponent } from 'src/app/date-filter-modal/date-filter-modal.component';
import { HttpClient } from '@angular/common/http';
import { environment } from 'src/environments/environment';

interface SyncRun {
  id: number;
  startedAt: string | null;
  finishedAt: string | null;
  status: string;
  appointmentsRead: number;
  patientsCreated: number;
  patientsUpdated: number;
  patientsSkipped: number;
  patientsCancelled: number;
  patientsMoved: number;
  errorMessage: string | null;
}

interface SyncStatus {
  source: string;
  intervalMs: number;
  staleAfterMs: number;
  stale: boolean;
  ageSeconds: number | null;
  pendingEvents: number;
  lastRun: SyncRun | null;
}

interface PatientGroup {
  study: number | string;
  patients: Patient[];
}

interface DoctorGroup {
  study: number | string;
  doctors: Doctor[];
}

interface DateGroup {
  date: string; // 'YYYY-MM-DD'
  groups: PatientGroup[]; // i gruppi per studio in quel giorno
}

/** Data di oggi (Europe/Rome del browser) in formato YYYY-MM-DD. */
function localTodayStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

@Component({
  selector: 'app-segreteria',
  templateUrl: './segreteria.page.html',
  styleUrls: ['./segreteria.page.scss'],
  standalone: false,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SegreteriaPage implements OnInit {
  userProfile$!: Observable<UserProfile | null>;
  patientsByStatus$!: Observable<{
    booked: PatientGroup[];
    waiting: PatientGroup[];
    inVisit: PatientGroup[];
    completed: PatientGroup[];
    bookedByDate: DateGroup[];
  }>;
  doctorsByStudy$!: Observable<DoctorGroup[]>;
  followUpCount$!: Observable<number>;

  // Filtro data per i prenotati
  filterDatePrenotati: string = localTodayStr();
  private filterDatePrenotati$ = new BehaviorSubject<string>(
    this.filterDatePrenotati,
  );
  segment: 'in_attesa' | 'prenotato' | 'completato' = 'in_attesa';

  // memorizzo qui il template, così non userò mai più getTemplate() a runtime
  ticketTpl!: TicketTemplate;
  private tplSub?: Subscription;

  // Stato del sync Medistudio (aggiornato via /sync/status)
  syncStatus: SyncStatus | null = null;
  syncError = false;
  private syncTimer?: ReturnType<typeof setInterval>;

  // Campi per le modali
  fullName: string = '';
  assignedStudy: number | null = null;
  doctorName: string = '';
  doctorStudy: number = NaN;
  smsSent: Set<string> = new Set();
  sendingWhatsApp: Set<string> = new Set();

  // Dati dell'user -> Da modificare
  userName: string = 'Nome Utente';
  userImage: string = 'path-to-image.jpg';
  appVersion: string = '';

  constructor(
    private modalController: ModalController,
    private toastCtrl: ToastController,
    private alertCtrl: AlertController,
    private menuCtrl: MenuController,
    private patientService: PatientService,
    private doctorService: DoctorService,
    private authService: AuthService,
    private tplService: TemplateService,
    private injector: Injector,
    private cdr: ChangeDetectorRef,
    private versionService: VersionService,
    private whatsappService: WhatsappService,
    private http: HttpClient,
  ) {
    this.appVersion = this.versionService.getVersion();
  }

  ngOnInit() {
    // Sottoscrivi (via async pipe) al profilo
    this.userProfile$ = this.authService.profile$;

    /* Divide i pazienti in base allo status
    this.patientsByStatus$ = this.patientService.patients$.pipe(
      tap((list) => console.log('PatientBystatus', list)),
      map((list) => this.groupByStatus(list))
    ); */

    this.patientsByStatus$ = combineLatest([
      this.patientService.patients$,
      this.doctorService.doctors$,
      this.filterDatePrenotati$.asObservable(),
    ]).pipe(
      map(([list, doctors, filterDate]) => {
        // 1) ottieni i quattro gruppi base
        const { waiting, inVisit, booked, completed } = this.groupByStatus(
          list,
          doctors,
          filterDate,
        );

        // 2) se non c’è filtro data, costruiamo bookedByDate
        let bookedByDate: { date: string; groups: PatientGroup[] }[] = [];
        if (!filterDate) {
          // estrai le date uniche dai prenotati
          const prenotatiAll = list.filter((p) => p.status === 'prenotato');
          const dates = Array.from(
            new Set(prenotatiAll.map((p) => p.appointment_time.split('T')[0])),
          ).sort();
          bookedByDate = dates.map((date) => {
            // raggruppa i prenotati di quel giorno senza etichetta "Tutti i prenotati"
            const slice = prenotatiAll.filter((p) =>
              p.appointment_time.startsWith(date),
            );
            return {
              date,
              groups: [
                {
                  study: '',
                  patients: slice.sort((a, b) =>
                    a.appointment_time.localeCompare(b.appointment_time),
                  ),
                },
              ],
            };
          });
        }

        // 3) ritorno l’oggetto con tutte e cinque le proprietà
        return { waiting, inVisit, booked, completed, bookedByDate };
      }),
    );

    // Carica i medici attivi solo una volta
    this.doctorsByStudy$ = this.doctorService.doctors$.pipe(
      map((list) => this.groupByStudy(list)),
    );

    // Stato del sync Medistudio: subito e poi ogni 15 s.
    this.loadSyncStatus();
    this.syncTimer = setInterval(() => this.loadSyncStatus(), 15_000);

    // Precarico il template del ticket
    runInInjectionContext(this.injector, () => {
      this.tplSub = this.tplService.getTemplate().subscribe((tpl) => {
        this.ticketTpl = tpl;
      });
    });

    // Conta i pazienti in follow-up (in_archivio e data > 3 mesi fa)
    this.followUpCount$ = this.patientService.patients$.pipe(
      map((list) => {
        const threeMonthsAgo = new Date();
        threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
        return list.filter(
          (p) =>
            p.status === 'in_archivio' &&
            !!p.last_visit_date &&
            new Date(p.last_visit_date) <= threeMonthsAgo,
        ).length;
      }),
    );
  }

  ngOnDestroy() {
    this.tplSub?.unsubscribe();
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
    }
  }

  // ===== Sync Medistudio =====

  loadSyncStatus(): void {
    this.http.get<SyncStatus>(`${environment.apiUrl}/sync/status`).subscribe({
      next: (status) => {
        this.syncStatus = status;
        this.syncError = false;
        this.cdr.markForCheck();
      },
      error: () => {
        this.syncError = true;
        this.cdr.markForCheck();
      },
    });
  }

  syncState(): 'ok' | 'stale' | 'error' | 'unknown' {
    if (this.syncError) return 'unknown';
    if (!this.syncStatus) return 'unknown';
    if (this.syncStatus.lastRun?.status === 'error') return 'error';
    return this.syncStatus.stale ? 'stale' : 'ok';
  }

  syncText(): string {
    if (this.syncError) return 'Medistudio: stato non disponibile';
    const status = this.syncStatus;
    if (!status) return 'Medistudio: verifica sync…';
    if (status.lastRun?.status === 'error') {
      return 'Medistudio: ultimo sync in errore';
    }
    if (!status.lastRun) return 'Medistudio: nessun sync eseguito';
    const age = status.ageSeconds ?? 0;
    if (status.stale) return `Medistudio: sync fermo da ${age} s`;
    return `Medistudio: aggiornato ${age} s fa`;
  }

  syncChipColor(): string {
    switch (this.syncState()) {
      case 'ok':
        return 'success';
      case 'stale':
        return 'warning';
      case 'error':
        return 'danger';
      default:
        return 'medium';
    }
  }

  syncChipText(): string {
    const state = this.syncState();
    if (state === 'unknown') {
      return this.syncStatus || this.syncError ? 'Medistudio ?' : 'Medistudio…';
    }
    if (state === 'error') return 'Medistudio errore';
    if (state === 'stale') return 'Medistudio fermo';
    const age = this.syncStatus?.ageSeconds ?? 0;
    return `Medistudio ${age}s`;
  }

  /** Chiude la segnalazione di spostamento/disdetta senza toccare la coda. */
  ackMedistudioEvent(patient: Patient): void {
    this.http
      .post<void>(
        `${environment.apiUrl}/sync/patients/${patient.id}/ack`,
        {},
      )
      .subscribe({
        next: () => {
          this.presentToast('Segnalazione Medistudio chiusa', 'success');
          this.loadSyncStatus();
        },
        error: () =>
          this.presentToast('Impossibile chiudere la segnalazione', 'danger'),
      });
  }

  eventLabel(patient: Patient): string {
    return patient.medistudio_event === 'annullato'
      ? 'Disdetto in Medistudio'
      : 'Spostato in Medistudio';
  }

  // Funzioni di Patient

  removePatient(patientId: string) {
    this.patientService.removePatient(patientId).subscribe();
  }

  async callPatient(patient: Patient): Promise<void> {
    // Usa assigned_doctor_id per pazienti in visita, o il nome per prenotati
    const doctorId = patient.assigned_doctor_id;
    if (!doctorId) {
      this.presentToast(`Paziente senza medico assegnato`, 'danger');
      return;
    }

    try {
      // Si può chiamare solo se il medico è segnato arrivato in studio
      const doctors = await firstValueFrom(this.doctorService.doctors$);
      const doc = doctors.find((d) => d.id === doctorId);
      if (doc && !doc.arrived) {
        this.presentToast(
          `Il medico ${doc.name} non è ancora arrivato in studio`,
          'warning',
        );
        return;
      }

      // Chiama il paziente
      await firstValueFrom(
        this.patientService.callPatient(patient.id).pipe(take(1)),
      );
      // Aggiorna il paziente in visita del medico
      await firstValueFrom(
        this.doctorService
          .updateLastPatient(doctorId, patient.full_name)
          .pipe(take(1)),
      );

      const doctorName = doc?.name || 'medico';

      this.presentToast(
        `Paziente ${patient.full_name} chiamato dal dott. ${doctorName}`,
        'success',
      );
    } catch (err: any) {
      this.presentToast(
        `Errore: ${err?.error?.error || err?.message}`,
        'danger',
      );
    }
  }

  async patientArrived(patient: Patient): Promise<void> {
    try {
      // Ora segna il paziente come arrivato
      // Il backend gestisce la conversione da assigned_doctor_name a assigned_doctor_id
      await firstValueFrom(
        this.patientService.markArrived(patient.id).pipe(take(1)),
      );

      this.presentToast(
        `✓ ${patient.full_name} è ora in sala d'attesa`,
        'success',
      );
    } catch (err: any) {
      console.error('Errore patientArrived:', err);
      // Gestisce gli errori dal backend con messaggi chiari
      const errorMsg =
        err?.error?.error || err?.message || 'Errore sconosciuto';

      if (errorMsg.includes('non è attualmente attivo')) {
        this.presentToast(
          `⚠ ${patient.assigned_doctor_name} non è disponibile al momento. Riassegna il paziente a un medico attivo prima dell'arrivo`,
          'danger',
        );
      } else if (errorMsg.includes('Nessun medico')) {
        this.presentToast(
          `⚠ ${patient.full_name} non ha un medico assegnato`,
          'danger',
        );
      } else {
        this.presentToast(
          `⚠ Impossibile segnare l'arrivo: ${errorMsg}`,
          'danger',
        );
      }
    }
  }

  // Funzioni di Doctor

  async reassignDoctor(patient: Patient): Promise<void> {
    const doctors = await firstValueFrom(this.doctorService.doctors$);
    const candidates = doctors.filter(
      (d) => d.id !== patient.assigned_doctor_id,
    );
    if (candidates.length === 0) {
      this.presentToast('Nessun altro medico attivo per oggi', 'warning');
      return;
    }
    const inputs = candidates.map((d) => ({
      name: 'doctor',
      type: 'radio' as const,
      label: `${d.name} (${d.study})`,
      value: d.id,
    }));
    const alert = await this.alertCtrl.create({
      header: 'Riassegna medico',
      subHeader: patient.full_name,
      inputs,
      buttons: [
        { text: 'Annulla', role: 'cancel' },
        {
          text: 'Riassegna',
          handler: (doctorId: string) => {
            if (!doctorId) return false;
            this.patientService
              .reassignDoctor(patient.id, doctorId)
              .subscribe({
                next: () =>
                  this.presentToast(
                    `Medico riassegnato per ${patient.full_name}`,
                    'success',
                  ),
                error: (err: any) =>
                  this.presentToast(
                    err?.error?.error ||
                      'Impossibile riassegnare il medico',
                    'danger',
                  ),
              });
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  async removeDoctor(id: string) {
    const patients = await firstValueFrom(this.patientService.patients$);
    // L'avviso compare solo se il medico ha pazienti in attesa, a prescindere
    // dal paziente in visita (che alla rimozione passa tra i completati).
    const waiting = patients.filter(
      (p) => p.assigned_doctor_id === id && p.status === 'in_attesa',
    );
    if (waiting.length === 0) {
      this.confirmRemoveDoctor(id);
      return;
    }
    const alert = await this.alertCtrl.create({
      header: 'Rimuovere il medico?',
      message: `Il medico ha ${waiting.length} ${waiting.length === 1 ? 'paziente' : 'pazienti'} in attesa. Verrà nascosto solo per oggi; i pazienti in attesa restano visibili e potranno essere riassegnati, mentre l'eventuale paziente in visita passerà tra i completati.`,
      buttons: [
        { text: 'Annulla', role: 'cancel' },
        {
          text: 'Rimuovi',
          role: 'destructive',
          handler: () => this.confirmRemoveDoctor(id),
        },
      ],
    });
    await alert.present();
  }

  private confirmRemoveDoctor(id: string) {
    this.doctorService.removeDoctor(id).subscribe({
      next: () => this.presentToast('Medico rimosso per oggi', 'success'),
      error: () => this.presentToast('Impossibile rimuovere il medico', 'danger'),
    });
  }

  async markDoctorArrived(doc: Doctor) {
    this.doctorService.markDoctorArrived(doc.id).subscribe({
      next: () =>
        this.presentToast(
          `${doc.name} è arrivato in studio`,
          'success',
        ),
      error: (err: any) =>
        this.presentToast(
          err?.error?.error || 'Impossibile segnare il medico arrivato',
          'danger',
        ),
    });
  }

  async editDoctorStudy(doc: Doctor) {
    const studies = [
      'Studio 1',
      'Studio 2',
      'Studio 3',
      'Studio 4',
      'Studio 5',
      'Studio 6',
      'Palestra',
    ];
    const current = String(doc.study ?? '');
    const inputs = studies.map((s) => ({
      name: 'study',
      type: 'radio' as const,
      label: s,
      value: s,
      checked: s === current,
    }));
    const alert = await this.alertCtrl.create({
      header: 'Cambia studio per oggi',
      subHeader: doc.name,
      inputs,
      buttons: [
        { text: 'Annulla', role: 'cancel' },
        {
          text: 'Salva',
          handler: (value: string) => {
            if (!value) return false;
            this.doctorService.updateDoctorStudy(doc.id, value).subscribe({
              next: () =>
                this.presentToast(`Studio aggiornato per ${doc.name}`, 'success'),
              error: () =>
                this.presentToast('Impossibile cambiare studio', 'danger'),
            });
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  // ========== Helpers ==========

  private groupByStatus(
    list: Patient[],
    doctors: Doctor[],
    filterDatePrenotati: string,
  ): {
    booked: PatientGroup[];
    waiting: PatientGroup[];
    inVisit: PatientGroup[];
    completed: PatientGroup[];
  } {
    // Data odierna (locale, come appointment_time)
    const todayStr = localTodayStr();

    const byStatus = (status: Patient['status']) => {
      // Filtro per status esatto: i chiamati (in_visita) escono subito da
      // "In attesa" e restano visibili su card medico e sala d'attesa.
      let slice = list.filter((p) => p.status === status);

      // applichiamo il filtro "oggi" su in_attesa
      if (status === 'in_attesa') {
        // solo quelli di oggi
        slice = slice.filter((p) => p.appointment_time?.startsWith(todayStr));
      }

      // applichiamo il filtro data selezionata su prenotato
      if (status === 'prenotato' && filterDatePrenotati) {
        slice = slice.filter((p) => {
          const appt = p.appointment_time;
          if (!appt || !filterDatePrenotati) {
            return true;
          }
          // estrai "YYYY-MM-DD" dal campo ISO completo
          const apptDate = appt.split('T')[0];
          return apptDate === filterDatePrenotati.split('T')[0];
        });
      }

      // Ordino per appointment_time crescente
      slice = slice.sort((a, b) =>
        a.appointment_time.localeCompare(b.appointment_time),
      );

      // Per i pazienti prenotati e completati, mostra sempre tutti in una lista singola senza raggruppamento per studio
      if (status === 'prenotato') {
        return [
          {
            study: 'Tutti i prenotati',
            patients: slice,
          },
        ];
      }

      if (status === 'completato') {
        return [
          {
            study: 'Visite Completate',
            patients: slice,
          },
        ];
      }

      // Per gli altri status, raggruppa per studio
      // Prima, crea una mappa medico -> studio per lookup veloce
      const doctorToStudyMap = new Map<string, number | string>();
      doctors.forEach((d) => {
        doctorToStudyMap.set(d.id, d.study);
      });

      // Studio del paziente: prima dal medico attivo, poi dal campo studio
      // (Medistudio) e, se il medico non è più in turno oggi, in un gruppo
      // di fallback così il paziente resta visibile e riassegnabile.
      const studyOf = (p: Patient): number | string => {
        if (p.assigned_doctor_id) {
          const docStudy = doctorToStudyMap.get(p.assigned_doctor_id);
          if (docStudy !== undefined) return docStudy;
        }
        if (p.assigned_study !== undefined && p.assigned_study !== null) {
          return p.assigned_study;
        }
        if (p.study) return p.study;
        return 'Senza studio';
      };

      // Estrai gli studi unici dai pazienti tramite i loro medici assegnati
      const studies = Array.from(new Set(slice.map(studyOf))).sort((a, b) => {
        const aIsNum = typeof a === 'number';
        const bIsNum = typeof b === 'number';

        if (aIsNum && bIsNum) {
          // entrambi numeri: ordina numericamente
          return (a as number) - (b as number);
        } else if (aIsNum) {
          // a numero, b stringa: a prima
          return -1;
        } else if (bIsNum) {
          // b numero, a stringa: b prima
          return 1;
        } else {
          // entrambi stringhe: ordina alfabeticamente
          return String(a).localeCompare(String(b));
        }
      });

      return studies.map((study) => ({
        study,
        patients: slice.filter((p) => studyOf(p) === study),
      }));
    };
    return {
      booked: byStatus('prenotato'),
      waiting: byStatus('in_attesa'),
      inVisit: byStatus('in_visita'),
      completed: (() => {
        // Raggruppa i pazienti completati per medico (doctor name)
        const completedPatients = list
          .filter((p) => p.status === 'completato')
          .sort((a, b) => a.appointment_time.localeCompare(b.appointment_time));

        // Crea una mappa medico -> pazienti
        const doctorToStudyMap = new Map<string, number | string>();
        doctors.forEach((d) => {
          doctorToStudyMap.set(d.id, d.study);
        });

        // Estrai i medici unici (usando assigned_doctor_name)
        const uniqueDoctors = Array.from(
          new Set(
            completedPatients
              .map((p) => p.assigned_doctor_name)
              .filter(
                (name): name is string => name !== undefined && name !== '',
              ),
          ),
        ).sort();

        // Raggruppa per medico
        return uniqueDoctors.map((doctorName) => ({
          study: doctorName,
          patients: completedPatients.filter(
            (p) => p.assigned_doctor_name === doctorName,
          ),
        }));
      })(),
    };
  }

  private groupByStudy(list: Doctor[]) {
    // Estrai i valori unici di study
    const uniqueStudies = Array.from(new Set(list.map((d) => d.study)));

    // Ordina: prima i numeri, poi le stringhe
    uniqueStudies.sort((a, b) => {
      const aIsNum = typeof a === 'number';
      const bIsNum = typeof b === 'number';

      if (aIsNum && bIsNum) {
        // entrambi numeri
        return (a as number) - (b as number);
      } else if (aIsNum) {
        // a numero, b stringa -> a prima
        return -1;
      } else if (bIsNum) {
        // b numero, a stringa -> b prima
        return 1;
      } else {
        // entrambi stringhe -> ordine alfabetico
        return String(a).localeCompare(String(b));
      }
    });

    // Mappa ai gruppi ordinati
    return uniqueStudies.map((study) => ({
      study,
      doctors: list.filter((d) => d.study === study),
    }));
  }

  // helper che raggruppa SOLO prenotati per studio e opzionalmente data
  // DEPRECATO: non usato più, mantenuto per retrocompatibilità
  private groupByStudyStatus(
    list: Patient[],
    dateFilter?: string,
  ): PatientGroup[] {
    let slice = dateFilter
      ? list.filter((p) => p.appointment_time.startsWith(dateFilter))
      : [...list];
    // ordino per appointment_time
    slice.sort((a, b) => a.appointment_time.localeCompare(b.appointment_time));

    // NOTA: questa funzione è deprecata, usa assigned_doctor tramite groupByStatus
    // Mantenuta solo per retrocompatibilità
    // Filtra solo pazienti con assigned_study valido (per retrocompatibilità)
    const studies = Array.from(
      new Set(
        slice
          .map((p) => p.assigned_study)
          .filter((s): s is number | string => s !== undefined),
      ),
    ).sort((a, b) => {
      const na = typeof a === 'number',
        nb = typeof b === 'number';
      if (na && nb) return (a as number) - (b as number);
      if (na) return -1;
      if (nb) return 1;
      return String(a).localeCompare(String(b));
    });
    return studies.map((study) => ({
      study,
      patients: slice.filter((p) => p.assigned_study === study),
    }));
  }

  isNumber(value: any): boolean {
    // Per fare in modo di mostrare Studio se numero o solo la stringa se stringa
    // prova a convertirlo in numero e verifica che non sia NaN
    return !isNaN(Number(value));
  }


  // Verifica se una stringa è un UUID valido
  private isValidUUID(str: string): boolean {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    return uuidRegex.test(str);
  }

  resetFilterDate() {
    this.filterDatePrenotati = '';
    this.filterDatePrenotati$.next('');
  }

  // ========== trackBy ==========

  trackByStudy(index: number, group: { study: number | string }) {
    return group.study;
  }

  trackByPatientId(index: number, item: Patient) {
    return item.id;
  }

  trackByDoctorId(index: number, item: Doctor) {
    return item.id;
  }

  // Modali

  async openAddPatientModal() {
    const modal = await this.modalController.create({
      component: AddPatientModalComponent,
      cssClass: 'custom-modal',
    });
    return await modal.present();
  }

  async openAddDoctorModal() {
    const modal = await this.modalController.create({
      component: AddDoctorModalComponent,
      cssClass: 'custom-modal',
    });
    return await modal.present();
  }

  async openEditPatientModal(patient: any) {
    console.log('openModale: ' + JSON.stringify(patient));
    const modal = await this.modalController.create({
      component: EditPatientModalComponent,
      cssClass: 'custom-modal',
      componentProps: {
        patientData: patient,
      },
    });
    return await modal.present();
  }

  async openDateFilter() {
    const modal = await this.modalController.create({
      component: DateFilterModalComponent,
      componentProps: {
        initialDate: this.filterDatePrenotati,
        showTime: false,
      },
      cssClass: 'custom-modal',
    });
    await modal.present();
    const { data } = await modal.onWillDismiss<{ date?: string }>();
    if (data?.date !== undefined) {
      // se l'utente ha premuto Conferma (anche con date = '')
      this.filterDatePrenotati = data.date;
      this.filterDatePrenotati$.next(data.date);
    }
  }

  // Menù
  openAppMenu() {
    this.menuCtrl.open('segreteria-menu');
  }

  // Print del ticket: nessun document.write e nessun HTML interpolato.
  async printTicket(patient: Patient) {
    if (!this.ticketTpl) return;
    if (patient.assigned_number === null || patient.assigned_number === undefined) {
      await this.presentToast(
        "Il numero di coda viene assegnato all'arrivo",
        'warning',
      );
      return;
    }

    const tpl = this.ticketTpl;
    const num = patient.assigned_number;

    // Apro subito la finestra (mantiene il gesto utente e non viene bloccata).
    const popup = window.open('', '_blank', 'width=400,height=600');
    if (!popup) {
      await this.presentToast(
        'Abilita i popup per stampare il ticket',
        'danger',
      );
      return;
    }

    let studio: number | string =
      patient.study || patient.assigned_study || 'N/A';
    if (patient.assigned_doctor_id) {
      const doctors = await firstValueFrom(this.doctorService.doctors$);
      const doctor = doctors.find((d) => d.id === patient.assigned_doctor_id);
      if (doctor) {
        studio = doctor.study;
      }
    }

    const doc = popup.document;
    doc.title = 'Ticket AllMed';

    const style = doc.createElement('style');
    style.textContent = `
      @page { size: auto; margin: 0; }
      body { margin: 0; padding: 0; }
      .ticket { padding: 1rem; box-sizing: border-box; text-align: center; font-family: Poppins, sans-serif; }
      .header-image { max-width: 100%; max-height: 150px; object-fit: contain; display: block; margin: 0 auto .5rem; }
      .queue { font-size: 1.8rem; margin: 1rem 0; color: #1f2b54; }
      .promo { display: flex; justify-content: center; align-items: center; width: 100%; height: 300px; overflow: hidden; }
      .promo-content { transform-origin: center center; }
    `;
    doc.head.appendChild(style);

    const root = doc.createElement('div');
    root.className = 'ticket';

    const images: HTMLImageElement[] = [];
    const headerImageUrl = (tpl.headerImageUrl || '').trim();
    if (/^https:\/\//i.test(headerImageUrl)) {
      const img = doc.createElement('img');
      img.className = 'header-image';
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.src = headerImageUrl;
      images.push(img);
      root.appendChild(img);
    }

    const title = doc.createElement('h2');
    title.style.margin = '.5rem 0';
    const primaryColor = tpl.styleJson?.primaryColor || '';
    title.style.color = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(primaryColor)
      ? primaryColor
      : '#0a3d66';
    title.textContent = tpl.headerText || '';
    root.appendChild(title);

    const appendQueueLine = (label: string, value: string | number) => {
      const labelEl = doc.createElement('p');
      labelEl.className = 'queue';
      labelEl.textContent = label;
      const valueEl = doc.createElement('div');
      valueEl.className = 'queue';
      valueEl.textContent = String(value);
      root.appendChild(labelEl);
      root.appendChild(valueEl);
    };
    appendQueueLine('Numero di coda', num ?? '');
    appendQueueLine('Studio assegnato', studio);

    const promoWrap = doc.createElement('div');
    promoWrap.className = 'promo';
    const promoContent = doc.createElement('div');
    promoContent.className = 'promo-content';
    promoContent.innerHTML = this.sanitizePromoHtml(tpl.promoHtml);
    promoWrap.appendChild(promoContent);
    root.appendChild(promoWrap);

    const footer = doc.createElement('footer');
    footer.style.marginTop = '1rem';
    footer.style.fontSize = '1rem';
    footer.style.whiteSpace = 'pre-line';
    footer.textContent = tpl.footerText || '';
    root.appendChild(footer);

    doc.body.appendChild(root);

    // Attende il caricamento delle immagini prima di stampare.
    await Promise.all(
      images.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete) {
              resolve();
              return;
            }
            img.addEventListener('load', () => resolve(), { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
          }),
      ),
    );

    const scaleX =
      promoWrap.clientWidth / Math.max(promoContent.scrollWidth, 1);
    const scaleY =
      promoWrap.clientHeight / Math.max(promoContent.scrollHeight, 1);
    const scale = Math.min(scaleX, scaleY, 1);
    if (Number.isFinite(scale) && scale > 0) {
      promoContent.style.transform = `scale(${scale})`;
    }

    popup.focus();
    const closePopup = () => {
      try {
        popup.close();
      } catch {
        /* finestra già chiusa */
      }
    };
    popup.addEventListener('afterprint', closePopup, { once: true });
    popup.print();
    setTimeout(closePopup, 60_000);
  }

  /** Seconda barriera XSS: il backend sanifica, il frontend risanifica. */
  private sanitizePromoHtml(html?: string): string {
    if (!html) return '';
    return DOMPurify.sanitize(html, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: [
        'style',
        'script',
        'iframe',
        'object',
        'embed',
        'form',
        'input',
        'button',
        'link',
        'meta',
        'base',
      ],
      FORBID_ATTR: ['srcdoc'],
      ALLOWED_URI_REGEXP: /^(?:(?:https|mailto|tel):|data:image\/)/i,
    });
  }

  // Toast

  async presentToast(message: string, color: 'success' | 'warning' | 'danger') {
    const toast = await this.toastCtrl.create({
      message,
      duration: 2000,
      color,
      position: 'bottom',
    });
    await toast.present();
  }

  // Funzioni per pazienti completati

  sendWhatsAppMessage(patient: Patient) {
    if (!patient.phone) {
      this.presentToast(
        `${patient.full_name} non ha un numero di telefono registrato`,
        'danger',
      );
      return;
    }

    // Pulisci e valida il numero di telefono
    const rawPhone = patient.phone.replace(/[+\s\-()/]/g, '');
    const phoneDigits = rawPhone.replace(/\D/g, '');
    if (phoneDigits.length < 9) {
      this.presentToast(
        `Il numero di ${patient.full_name} è troppo corto (${patient.phone})`,
        'danger',
      );
      return;
    }
    if (phoneDigits.length > 15) {
      this.presentToast(
        `Il numero di ${patient.full_name} è troppo lungo (${patient.phone})`,
        'danger',
      );
      return;
    }

    const cleanedName = patient.full_name
      .replace(/\s*\(\d{2}\/\d{2}\/\d{4}\)\s*$/, '')
      .trim();

    const landingLink = `https://www.allmedfisio.it/recensione/?n=${encodeURIComponent(cleanedName)}`;

    // Traccia l'invio in corso per mostrare lo spinner
    const nextSending = new Set(this.sendingWhatsApp);
    nextSending.add(patient.id);
    this.sendingWhatsApp = nextSending;

    this.whatsappService
      .sendMessage(patient.full_name, patient.phone, landingLink, patient.id)
      .pipe(
        finalize(() => {
          const done = new Set(this.sendingWhatsApp);
          done.delete(patient.id);
          this.sendingWhatsApp = done;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: () => {
          this.presentToast(
            `WhatsApp a ${patient.full_name} inviato!`,
            'success',
          );
          const nextSent = new Set(this.smsSent);
          nextSent.add(patient.id);
          this.smsSent = nextSent;
          this.cdr.markForCheck();
        },
        error: (err: any) => {
          console.error('Errore invio WhatsApp:', err);
          this.presentToast(
            this.whatsappErrorMessage(err, patient.full_name),
            'danger',
          );
        },
      });
  }

  private whatsappErrorMessage(err: any, patientName: string): string {
    const raw = err?.error?.error;

    if (!raw) {
      return 'Impossibile raggiungere il server. Verifica la connessione internet.';
    }

    // Messaggi specifici per ogni caso
    if (raw === 'Servizio WhatsApp non configurato') {
      return 'Il servizio WhatsApp non è al momento disponibile. Riprova più tardi.';
    }
    if (raw.includes('Errore OpenWA: 404')) {
      return `Il numero di ${patientName} non risulta registrato su WhatsApp. Verifica che sia corretto.`;
    }
    if (raw.includes('Errore OpenWA: 400')) {
      return `Il numero di ${patientName} non è stato accettato da WhatsApp. Verifica che il formato sia corretto (es. 3331234567).`;
    }
    if (raw.includes('Errore OpenWA: 502')) {
      return 'Il server WhatsApp non ha risposto in tempo. Riprova tra qualche minuto.';
    }
    if (raw.includes('Errore OpenWA: 500')) {
      return 'Il server WhatsApp ha riscontrato un problema interno. Riprova più tardi.';
    }
    if (raw.includes('Errore OpenWA:')) {
      return 'Il server WhatsApp ha restituito un errore imprevisto. Riprova più tardi.';
    }

    // Fallback
    return `Impossibile inviare WhatsApp a ${patientName}. Riprova più tardi.`;
  }

  isSmsSent(patientId: string): boolean {
    return this.smsSent.has(patientId);
  }

  isWhatsappSent(patient: Patient): boolean {
    return !!patient.whatsapp_sent_at || this.smsSent.has(patient.id);
  }

  completeCycle(patient: Patient) {
    // Archivia il paziente e registra la data di fine ciclo
    this.patientService.archivePatient(patient.id).subscribe(
      () => {
        this.presentToast(
          `Ciclo completato per ${patient.full_name}`,
          'success',
        );
      },
      (error) => {
        console.error('Errore archiviazione:', error);
        this.presentToast(
          `Errore nell'archiviazione di ${patient.full_name}`,
          'danger',
        );
      },
    );
  }

  // Logout

  logout() {
    this.authService.logout();
  }
}
