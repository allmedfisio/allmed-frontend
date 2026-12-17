import { Injectable } from '@angular/core';
import { environment } from 'src/environments/environment';
import { BehaviorSubject, Observable } from 'rxjs';
import { shareReplay } from 'rxjs/operators';
import { Socket } from 'socket.io-client';
import { HttpClient } from '@angular/common/http';
import { RealtimeService } from './realtime.service';

export interface Patient {
  id: string;
  full_name: string;
  assigned_number: number | null;
  assigned_study?: number | string; // mantenuto per retrocompatibilità, deprecato
  assigned_doctor_id?: string;
  assigned_doctor_name?: string;
  status:
    | 'prenotato'
    | 'in_attesa'
    | 'in_visita'
    | 'completato'
    | 'in_archivio'
    | 'annullato';
  phone?: string;
  last_visit_date?: string;
  appointment_time: string;
  appointment_end?: string | null;
  service?: string | null;
  study?: string | null;
  notes?: string | null;
  sms_optout?: boolean;
  is_provisional?: boolean;
  is_reminder?: boolean;
  medistudio_appointment_id?: number | null;
  medistudio_event?: 'annullato' | 'spostato' | null;
  whatsapp_sent_at?: string | null;
}

/** Payload minimo della sala d'attesa: nessun dato anagrafico. */
export interface SalaPatient {
  id: string;
  assigned_number: number | null;
  assigned_doctor_id: string | null;
  status: Patient['status'];
  appointment_time: string | null;
}

/** Payload dello studio medico: solo i pazienti attivi di quello studio. */
export interface StudioPatient {
  id: string;
  full_name: string;
  assigned_number: number | null;
  assigned_doctor_id: string;
  status: Patient['status'];
  appointment_time: string | null;
  service?: string | null;
  notes?: string | null;
}

type PatientDelta = Partial<Patient> & { id: string };

@Injectable({
  providedIn: 'root',
})
export class PatientService {
  private _patients$ = new BehaviorSubject<Patient[]>([]);
  private _salaPatients$ = new BehaviorSubject<SalaPatient[]>([]);
  private _studioPatients$ = new BehaviorSubject<StudioPatient[]>([]);

  public socket: Socket;
  private joinedSala = false;
  private joinedStudy: string | null = null;

  constructor(
    private http: HttpClient,
    private realtime: RealtimeService,
  ) {
    this.socket = this.realtime.connection;

    this.socket.on('patientsSnapshot', (data: Patient[]) => {
      this._patients$.next(Array.isArray(data) ? data : []);
    });

    this.socket.on('patientChanged', (payload: PatientDelta) => {
      const currentList = this._patients$.value;
      const idx = currentList.findIndex((p) => p.id === payload.id);

      if (idx > -1) {
        currentList[idx] = { ...currentList[idx], ...payload };
      } else {
        currentList.push(payload as Patient);
      }

      this._patients$.next([...currentList]);
    });

    this.socket.on('patientRemoved', ({ id }: { id: string }) => {
      this._patients$.next(
        this._patients$.value.filter((p) => p.id !== id),
      );
    });

    this.socket.on('salaSnapshot', (data: SalaPatient[]) => {
      this._salaPatients$.next(Array.isArray(data) ? data : []);
    });

    this.socket.on('studioSnapshot', (data: StudioPatient[]) => {
      this._studioPatients$.next(Array.isArray(data) ? data : []);
    });

    this.socket.on('connect', () => this.rejoinRooms());
    this.socket.on('connect_error', (err: Error) => {
      if (err?.message !== 'unauthorized') {
        console.error('PatientService ▶︎ connect_error', err?.message);
      }
    });

    if (this.socket.connected) {
      this.rejoinRooms();
    }
  }

  /** Lista completa: solo per admin e segreteria. */
  get patients$(): Observable<Patient[]> {
    return this._patients$.asObservable().pipe(shareReplay(1));
  }

  /** Lista minima per la sala d'attesa. */
  get salaPatients$(): Observable<SalaPatient[]> {
    return this._salaPatients$.asObservable().pipe(shareReplay(1));
  }

  /** Pazienti attivi dello studio del medico. */
  get studioPatients$(): Observable<StudioPatient[]> {
    return this._studioPatients$.asObservable().pipe(shareReplay(1));
  }

  joinSegreteria(): void {
    this.socket.emit('joinSegreteria');
  }

  joinSala(): void {
    this.joinedSala = true;
    this.socket.emit('joinSala');
  }

  joinStudio(studyId: number | string): void {
    this.joinedStudy = String(studyId);
    this.socket.emit('joinStudio', this.joinedStudy);
  }

  /** Dopo una riconnessione le stanze vanno richieste di nuovo. */
  private rejoinRooms(): void {
    const role = localStorage.getItem('role');
    if (role === 'admin' || role === 'segreteria') {
      this.socket.emit('joinSegreteria');
    }
    if (this.joinedSala) {
      this.socket.emit('joinSala');
    }
    if (this.joinedStudy) {
      this.socket.emit('joinStudio', this.joinedStudy);
    }
  }

  addPatient(
    full_name: string,
    assigned_doctor: string,
    appointment_time: string,
    status: string,
    phone?: string,
  ): Observable<Patient> {
    return this.http.post<Patient>(`${environment.apiUrl}/patients`, {
      full_name,
      assigned_doctor,
      appointment_time,
      status,
      phone,
    });
  }

  bulkCreate(patients: any[]): Observable<any> {
    return this.http.post(`${environment.apiUrl}/patients/bulk`, {
      data: patients,
    });
  }

  markArrived(patientId: string): Observable<{ id: string; status: string }> {
    return this.http.put<{ id: string; status: string }>(
      `${environment.apiUrl}/patients/${patientId}/arrive`,
      {},
    );
  }

  callPatient(patientId: string): Observable<{ id: string; status: string }> {
    return this.http.put<{ id: string; status: string }>(
      `${environment.apiUrl}/patients/${patientId}/call`,
      {},
    );
  }

  updatePatient(patientId: string, data: Partial<Patient>): Observable<void> {
    return this.http.put<void>(
      `${environment.apiUrl}/patients/${patientId}`,
      data,
    );
  }

  removePatient(patientId: string): Observable<void> {
    return this.http.delete<void>(
      `${environment.apiUrl}/patients/${patientId}`,
    );
  }

  reassignDoctor(
    patientId: string,
    doctorId: string,
  ): Observable<{
    id: string;
    assigned_doctor_id: string;
    assigned_doctor_name: string;
  }> {
    return this.http.put<{
      id: string;
      assigned_doctor_id: string;
      assigned_doctor_name: string;
    }>(`${environment.apiUrl}/patients/${patientId}/doctor`, {
      doctor_id: doctorId,
    });
  }

  archivePatient(patientId: string): Observable<void> {
    return this.http.put<void>(
      `${environment.apiUrl}/patients/${patientId}/archive`,
      {},
    );
  }

  getByStudy$(studyId: number) {
    return this.http.get<{ current: Patient | null; next: Patient | null }>(
      `${environment.apiUrl}/patients/study/${studyId}`,
    );
  }
}
