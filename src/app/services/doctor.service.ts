import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable } from 'rxjs';
import { Socket } from 'socket.io-client';
import { tap } from 'rxjs/operators';
import { environment } from 'src/environments/environment';
import { RealtimeService } from './realtime.service';

export interface Doctor {
  id: string;
  name: string;
  study: number | string;
  last_patient?: string;
  medistudio_doctor_id?: number | null;
  manual?: boolean;
  shift_start?: string | null;
  shift_end?: string | null;
  arrived?: boolean;
}

export interface DoctorList {
  medistudio_doctor_id: number;
  name: string;
  study: string | null;
}

@Injectable({ providedIn: 'root' })
export class DoctorService {
  private _doctors$ = new BehaviorSubject<Doctor[]>([]);
  public doctors$ = this._doctors$.asObservable();
  private socket: Socket;

  constructor(
    private http: HttpClient,
    private realtime: RealtimeService,
  ) {
    this.socket = this.realtime.connection;

    // Il backend invia la lista a ogni connessione autenticata e a ogni
    // modifica: niente più join alla stanza segreteria da parte di tutti.
    this.socket.on('doctorsSnapshot', (list: Doctor[]) => {
      this._doctors$.next(Array.isArray(list) ? list : []);
    });

    this.loadDoctors();
  }

  /** Ricarica la lista di medici da backend e la spinge nel BehaviorSubject */
  private loadDoctors(): void {
    this.http
      .get<Doctor[]>(`${environment.apiUrl}/doctors/active-doctors`)
      .subscribe({
        next: (list) => this._doctors$.next(list),
        error: () => console.error('DoctorService ▶︎ caricamento medici fallito'),
      });
  }

  /** Ottiene tutti i medici (inclusi quelli non attivi) dalla master list */
  getAllDoctors(): Observable<Doctor[]> {
    return this.http.get<Doctor[]>(`${environment.apiUrl}/doctors/all-doctors`);
  }

  /** Ottiene i medici disponibili da Medistudio (nome + studio + id). */
  getDoctorList(): Observable<DoctorList[]> {
    return this.http.get<DoctorList[]>(
      `${environment.apiUrl}/doctors/doctor-list`,
    );
  }

  //Aggiunge un nuovo medico
  addDoctor(
    name: string,
    study: number | string,
    medistudioDoctorId?: number,
  ): Observable<Doctor> {
    const body: Record<string, unknown> = { name, study };
    if (medistudioDoctorId) {
      body['medistudio_doctor_id'] = medistudioDoctorId;
    }
    return this.http
      .post<Doctor>(`${environment.apiUrl}/doctors`, body)
      .pipe(tap(() => this.loadDoctors()));
  }

  // Rimuove un medico (per oggi)
  removeDoctor(doctorId: string): Observable<void> {
    return this.http
      .delete<void>(`${environment.apiUrl}/doctors/${doctorId}`)
      .pipe(tap(() => this.loadDoctors()));
  }

  // Segna il medico arrivato in studio (visibile in sala d'attesa per oggi)
  markDoctorArrived(doctorId: string): Observable<void> {
    return this.http
      .put<void>(`${environment.apiUrl}/doctors/${doctorId}/arrived`, {})
      .pipe(tap(() => this.loadDoctors()));
  }

  // Cambia lo studio del medico (override per oggi)
  updateDoctorStudy(doctorId: string, study: string): Observable<{ id: string; study: string }> {
    return this.http
      .put<{ id: string; study: string }>(
        `${environment.apiUrl}/doctors/${doctorId}/study`,
        { study },
      )
      .pipe(tap(() => this.loadDoctors()));
  }

  //Aggiorna l'ultimo paziente chiamato per un medico
  updateLastPatient(doctorId: string, lastPatient: string): Observable<void> {
    return this.http
      .put<void>(`${environment.apiUrl}/doctors/${doctorId}/call`, {
        last_patient: lastPatient,
      })
      .pipe(
        tap(() => {
          this.loadDoctors();
        }),
      );
  }
}
