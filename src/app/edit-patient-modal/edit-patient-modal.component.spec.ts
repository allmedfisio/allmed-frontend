import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { IonicModule } from '@ionic/angular';
import { FormsModule } from '@angular/forms';
import { HttpClientTestingModule } from '@angular/common/http/testing';

import { EditPatientModalComponent } from './edit-patient-modal.component';
import { realtimeStubProvider } from '../testing/test-stubs';
import { Patient } from '../services/patient.service';

describe('EditPatientModalComponent', () => {
  let component: EditPatientModalComponent;
  let fixture: ComponentFixture<EditPatientModalComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      declarations: [EditPatientModalComponent],
      imports: [
        IonicModule.forRoot(),
        FormsModule,
        HttpClientTestingModule,
      ],
      providers: [realtimeStubProvider],
    }).compileComponents();

    fixture = TestBed.createComponent(EditPatientModalComponent);
    component = fixture.componentInstance;
    component.patientData = {
      id: '00000000-0000-0000-0000-000000000001',
      full_name: 'Mario Rossi',
      assigned_number: null,
      status: 'prenotato',
      appointment_time: '2026-01-01T10:00:00',
      medistudio_appointment_id: null,
    } as Patient;
    fixture.detectChanges();
  }));

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
