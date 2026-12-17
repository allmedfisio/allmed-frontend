import { ComponentFixture, TestBed } from '@angular/core/testing';
import { IonicModule } from '@ionic/angular';
import { FormsModule } from '@angular/forms';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';

import { SegreteriaPage } from './segreteria.page';
import { realtimeStubProvider } from 'src/app/testing/test-stubs';

describe('SegreteriaPage', () => {
  let component: SegreteriaPage;
  let fixture: ComponentFixture<SegreteriaPage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [SegreteriaPage],
      imports: [
        IonicModule.forRoot(),
        FormsModule,
        HttpClientTestingModule,
        RouterTestingModule,
      ],
      providers: [realtimeStubProvider],
    }).compileComponents();

    fixture = TestBed.createComponent(SegreteriaPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture?.destroy();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
