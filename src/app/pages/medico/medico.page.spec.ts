import { ComponentFixture, TestBed } from '@angular/core/testing';
import { IonicModule } from '@ionic/angular';
import { FormsModule } from '@angular/forms';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';

import { MedicoPage, buildMedicoView } from './medico.page';
import { StudioPatient } from 'src/app/services/patient.service';
import { Doctor } from 'src/app/services/doctor.service';
import { realtimeStubProvider } from 'src/app/testing/test-stubs';

function patient(
  id: string,
  doctorId: string,
  status: StudioPatient['status'],
  time: string,
  name = `Paziente ${id}`,
): StudioPatient {
  return {
    id,
    full_name: name,
    assigned_number: status === 'in_attesa' ? 10 : null,
    assigned_doctor_id: doctorId,
    status,
    appointment_time: `2026-07-01T${time}:00`,
    service: 'Fisioterapia',
  };
}

const doctorA: Doctor = {
  id: 'doc-a',
  name: 'Dott. Primo',
  study: 'Studio 4',
  shift_start: '14:00',
  shift_end: '16:00',
};

const doctorB: Doctor = {
  id: 'doc-b',
  name: 'Dott. Secondo',
  study: 'Studio 4',
  shift_start: '16:00',
  shift_end: '20:00',
};

describe('MedicoPage', () => {
  let component: MedicoPage;
  let fixture: ComponentFixture<MedicoPage>;

  beforeEach(async () => {
    localStorage.setItem('myStudyId', '3');
    await TestBed.configureTestingModule({
      declarations: [MedicoPage],
      imports: [
        IonicModule.forRoot(),
        FormsModule,
        HttpClientTestingModule,
        RouterTestingModule,
      ],
      providers: [
        realtimeStubProvider,
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ id: '3' }) } },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MedicoPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture?.destroy();
    localStorage.removeItem('myStudyId');
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

describe('buildMedicoView', () => {
  const patients = [
    patient('a-visita', 'doc-a', 'in_visita', '14:00'),
    patient('a-attesa', 'doc-a', 'in_attesa', '14:30'),
    patient('a-prenotato', 'doc-a', 'prenotato', '15:45'),
    patient('b-attesa', 'doc-b', 'in_attesa', '16:30'),
    patient('b-prenotato', 'doc-b', 'prenotato', '17:00'),
    patient('altro-studio', 'doc-altro', 'in_attesa', '14:00'),
  ];

  it('alle 15:00 mostra solo il primo medico di Studio 4', () => {
    // 13:00 UTC = 15:00 Europe/Rome (luglio)
    const now = new Date('2026-07-01T13:00:00Z');
    const view = buildMedicoView(
      patients,
      [doctorA, doctorB],
      4,
      now,
    );

    expect(view.activeDoctorName).toBe('Dott. Primo');
    expect(view.currentPatient?.id).toBe('a-visita');
    expect(view.nextPatient?.id).toBe('a-attesa');
    expect(view.agendaPatients.map((p) => p.id)).toEqual([
      'a-attesa',
      'a-prenotato',
    ]);
  });

  it('alle 16:00 passa al secondo medico dello stesso studio', () => {
    // 14:00 UTC = 16:00 Europe/Rome (luglio)
    const now = new Date('2026-07-01T14:00:00Z');
    const view = buildMedicoView(
      patients,
      [doctorA, doctorB],
      4,
      now,
    );

    expect(view.activeDoctorName).toBe('Dott. Secondo');
    expect(view.currentPatient).toBeNull();
    expect(view.nextPatient?.id).toBe('b-attesa');
    expect(view.agendaPatients.map((p) => p.id)).toEqual([
      'b-attesa',
      'b-prenotato',
    ]);
  });

  it('aggiorna agenda e paziente in visita quando il medico chiama', () => {
    const now = new Date('2026-07-01T13:00:00Z');
    const queue = [
      patient('a-attesa', 'doc-a', 'in_attesa', '14:30'),
      patient('a-prenotato', 'doc-a', 'prenotato', '15:45'),
    ];
    const before = buildMedicoView(queue, [doctorA], 4, now);
    expect(before.currentPatient).toBeNull();
    expect(before.nextPatient?.id).toBe('a-attesa');

    const called = queue.map((p) =>
      p.id === 'a-attesa' ? { ...p, status: 'in_visita' as const } : p,
    );
    const after = buildMedicoView(called, [doctorA], 4, now);

    expect(after.currentPatient?.id).toBe('a-attesa');
    expect(after.nextPatient).toBeNull();
    expect(after.agendaPatients.map((p) => p.id)).toEqual(['a-prenotato']);
  });

  it('senza orari di turno mostra i medici dello studio', () => {
    const now = new Date('2026-07-01T13:00:00Z');
    const noShiftA: Doctor = { ...doctorA, shift_start: null, shift_end: null };
    const noShiftB: Doctor = { ...doctorB, shift_start: null, shift_end: null };
    const view = buildMedicoView(
      [patient('a', 'doc-a', 'in_attesa', '14:30'), patient('b', 'doc-b', 'prenotato', '17:00')],
      [noShiftA, noShiftB],
      4,
      now,
    );
    expect(view.agendaPatients.map((p) => p.id)).toEqual(['a', 'b']);
  });
});
