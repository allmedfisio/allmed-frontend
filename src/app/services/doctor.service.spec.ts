import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';

import { DoctorService } from './doctor.service';
import { realtimeStubProvider } from '../testing/test-stubs';
import { environment } from 'src/environments/environment';

describe('DoctorService', () => {
  let service: DoctorService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [realtimeStubProvider],
    });
    service = TestBed.inject(DoctorService);
    httpMock = TestBed.inject(HttpTestingController);
    // Scarica la GET iniziale di active-doctors.
    httpMock
      .expectOne(`${environment.apiUrl}/doctors/active-doctors`)
      .flush([]);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('markDoctorArrived chiama PUT /doctors/:id/arrived', () => {
    service.markDoctorArrived('doc-1').subscribe();

    const req = httpMock.expectOne(
      `${environment.apiUrl}/doctors/doc-1/arrived`,
    );
    expect(req.request.method).toBe('PUT');
    req.flush(null);

    httpMock
      .expectOne(`${environment.apiUrl}/doctors/active-doctors`)
      .flush([]);
  });
});
