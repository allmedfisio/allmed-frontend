import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { IonicModule } from '@ionic/angular';
import { FormsModule } from '@angular/forms';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { BehaviorSubject, firstValueFrom } from 'rxjs';

import { SalaAttesaPage, layoutColumns } from './sala-attesa.page';
import { Doctor, DoctorService } from 'src/app/services/doctor.service';
import { SalaPatient, PatientService } from 'src/app/services/patient.service';

describe('SalaAttesaPage', () => {
  let component: SalaAttesaPage;
  let fixture: ComponentFixture<SalaAttesaPage>;
  let doctors$: BehaviorSubject<Doctor[]>;
  let salaPatients$: BehaviorSubject<SalaPatient[]>;

  beforeEach(async () => {
    doctors$ = new BehaviorSubject<Doctor[]>([]);
    salaPatients$ = new BehaviorSubject<SalaPatient[]>([]);

    await TestBed.configureTestingModule({
      declarations: [SalaAttesaPage],
      imports: [
        IonicModule.forRoot(),
        FormsModule,
        HttpClientTestingModule,
        RouterTestingModule,
      ],
      providers: [
        provideNoopAnimations(),
        { provide: DoctorService, useValue: { doctors$ } },
        {
          provide: PatientService,
          useValue: { salaPatients$, joinSala: () => {} },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SalaAttesaPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture?.destroy();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('calcola la griglia in base al numero di medici', () => {
    const landscape = { width: 1920, height: 1080 };
    const portrait = { width: 1080, height: 1920 };
    expect(layoutColumns(0, landscape.width, landscape.height)).toBe(1);
    // fino a 3 medici: schede orizzontali, una colonna
    expect(layoutColumns(2, landscape.width, landscape.height)).toBe(1);
    expect(layoutColumns(3, landscape.width, landscape.height)).toBe(1);
    expect(layoutColumns(3, portrait.width, portrait.height)).toBe(1);
    // da 4 in su: griglia
    expect(layoutColumns(4, landscape.width, landscape.height)).toBe(2);
    expect(layoutColumns(4, portrait.width, portrait.height)).toBe(2);
    expect(layoutColumns(6, landscape.width, landscape.height)).toBe(3);
    expect(layoutColumns(6, portrait.width, portrait.height)).toBe(2);
    expect(layoutColumns(7, landscape.width, landscape.height)).toBe(4);
    expect(layoutColumns(9, landscape.width, landscape.height)).toBe(3);
    expect(layoutColumns(10, landscape.width, landscape.height)).toBe(4);
    expect(layoutColumns(10, portrait.width, portrait.height)).toBe(3);
    expect(layoutColumns(12, portrait.width, portrait.height)).toBe(3);
  });

  it('mostra nome, Studio e numero nella scheda', () => {
    doctors$.next([
      {
        id: 'doc-1',
        name: 'Dott.ssa Boglione Arianna',
        study: 'Studio 2',
        arrived: true,
      },
    ]);
    salaPatients$.next([
      {
        id: 'p-1',
        assigned_number: 1352,
        assigned_doctor_id: 'doc-1',
        status: 'in_visita',
        appointment_time: '2026-12-19T10:00:00',
      },
    ]);

    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.doctor-card').length).toBe(1);
    expect(el.querySelector('.name')?.textContent).toContain(
      'Boglione Arianna',
    );
    expect(el.querySelector('.study-label')?.textContent).toBe('Studio');
    expect(el.querySelector('.study-num')?.textContent?.trim()).toBe('2');
    expect(el.querySelector('.num-val')?.textContent?.trim()).toBe('1352');
    // un solo medico: una colonna, altezza da due righe (scheda come con 2 medici)
    const grid = el.querySelector('.sala-grid') as HTMLElement;
    expect(grid.style.getPropertyValue('--cols')).toBe('1');
    expect(grid.style.getPropertyValue('--rows')).toBe('2');
  });

  it('con 1 o 2 medici le schede sono orizzontali; da 4 in su in griglia', () => {
    const make = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: 'doc-' + i,
        name: 'Dott. Medico ' + i,
        study: 'Studio ' + (i + 1),
        arrived: true,
      }));
    doctors$.next(make(2));
    fixture.detectChanges();
    let grid = fixture.nativeElement.querySelector('.sala-grid') as HTMLElement;
    expect(grid.style.getPropertyValue('--cols')).toBe('1');
    expect(grid.style.getPropertyValue('--rows')).toBe('2');
    expect(grid.classList.contains('wide')).toBeTrue();

    doctors$.next(make(3));
    fixture.detectChanges();
    grid = fixture.nativeElement.querySelector('.sala-grid') as HTMLElement;
    expect(grid.style.getPropertyValue('--cols')).toBe('1');
    expect(grid.style.getPropertyValue('--rows')).toBe('3');
    expect(grid.classList.contains('wide')).toBeTrue();

    doctors$.next(make(4));
    fixture.detectChanges();
    grid = fixture.nativeElement.querySelector('.sala-grid') as HTMLElement;
    expect(Number(grid.style.getPropertyValue('--cols'))).toBeGreaterThanOrEqual(
      2,
    );
    expect(grid.classList.contains('wide')).toBeFalse();
  });

  it("mostra in sala d'attesa solo i medici segnati arrivati", async () => {
    doctors$.next([
      {
        id: 'doc-arrivato',
        name: 'Dott. Arrivato',
        study: 'Studio 2',
        arrived: true,
      },
      {
        id: 'doc-assente',
        name: 'Dott.ssa Assente',
        study: 'Studio 2',
        arrived: false,
      },
    ]);
    salaPatients$.next([
      {
        id: 'p-1',
        assigned_number: 1352,
        assigned_doctor_id: 'doc-arrivato',
        status: 'in_visita',
        appointment_time: '2026-12-19T10:00:00',
      },
    ]);

    const rows = await firstValueFrom(component.rows$);
    expect(rows.length).toBe(1);
    expect(rows[0].doctorName).toBe('Dott. Arrivato');
    expect(rows[0].study).toBe('Studio 2');
    expect(rows[0].studyLabel).toBe('Studio');
    expect(rows[0].studyNumber).toBe('2');
    expect(rows[0].patientNumber).toBe(1352);
    expect(rows[0].numberDigits).toBe(4);
  });

  it("senza medici arrivati non mostra card né messaggi", async () => {
    doctors$.next([
      {
        id: 'doc-assente',
        name: 'Dott.ssa Assente',
        study: 'Studio 2',
        arrived: false,
      },
    ]);

    const rows = await firstValueFrom(component.rows$);
    expect(rows.length).toBe(0);

    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.doctor-card').length).toBe(0);
    expect(fixture.nativeElement.textContent).not.toContain('Nessun medico');
  });
});
