import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { IonicModule } from '@ionic/angular';
import { FormsModule } from '@angular/forms';
import { HttpClientTestingModule } from '@angular/common/http/testing';

import { AddDoctorModalComponent } from './add-doctor-modal.component';
import { realtimeStubProvider } from '../testing/test-stubs';

describe('AddDoctorModalComponent', () => {
  let component: AddDoctorModalComponent;
  let fixture: ComponentFixture<AddDoctorModalComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      declarations: [AddDoctorModalComponent],
      imports: [
        IonicModule.forRoot(),
        FormsModule,
        HttpClientTestingModule,
      ],
      providers: [realtimeStubProvider],
    }).compileComponents();

    fixture = TestBed.createComponent(AddDoctorModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }));

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
