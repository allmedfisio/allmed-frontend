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
  arrived: true,
};

const doctorB: Doctor = {
  id: 'doc-b',
  name: 'Dott. Secondo',
  study: 'Studio 4',
  arrived: false,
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

  it('senza medico arrivato nello studio la vista è vuota', () => {
    const view = buildMedicoView(
      patients,
      [{ ...doctorA, arrived: false }, doctorB],
      4,
    );

    expect(view.activeDoctorName).toBeNull();
    expect(view.currentPatient).toBeNull();
    expect(view.nextPatient).toBeNull();
    expect(view.agendaPatients).toEqual([]);
  });

  it('mostra solo i pazienti del medico arrivato nello studio', () => {
    const view = buildMedicoView(patients, [doctorA, doctorB], 4);

    expect(view.activeDoctorName).toBe('Dott. Primo');
    expect(view.currentPatient?.id).toBe('a-visita');
    expect(view.nextPatient?.id).toBe('a-attesa');
    expect(view.agendaPatients.map((p) => p.id)).toEqual([
      'a-attesa',
      'a-prenotato',
    ]);
  });

  it('quando arriva l’altro medico dello stesso studio cambia agenda', () => {
    const view = buildMedicoView(
      patients,
      [{ ...doctorA, arrived: false }, { ...doctorB, arrived: true }],
      4,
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
    const queue = [
      patient('a-attesa', 'doc-a', 'in_attesa', '14:30'),
      patient('a-prenotato', 'doc-a', 'prenotato', '15:45'),
    ];
    const before = buildMedicoView(queue, [doctorA], 4);
    expect(before.currentPatient).toBeNull();
    expect(before.nextPatient?.id).toBe('a-attesa');

    const called = queue.map((p) =>
      p.id === 'a-attesa' ? { ...p, status: 'in_visita' as const } : p,
    );
    const after = buildMedicoView(called, [doctorA], 4);

    expect(after.currentPatient?.id).toBe('a-attesa');
    expect(after.nextPatient).toBeNull();
    expect(after.agendaPatients.map((p) => p.id)).toEqual(['a-prenotato']);
  });

  it('non mostra i pazienti di un altro studio', () => {
    const view = buildMedicoView(patients, [doctorA], 2);
    expect(view.activeDoctorName).toBeNull();
    expect(view.agendaPatients).toEqual([]);
  });
});
