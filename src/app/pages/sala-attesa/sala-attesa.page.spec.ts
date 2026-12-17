import { ComponentFixture, TestBed } from '@angular/core/testing';
import { IonicModule } from '@ionic/angular';
import { FormsModule } from '@angular/forms';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';

import { SalaAttesaPage } from './sala-attesa.page';
import { realtimeStubProvider } from 'src/app/testing/test-stubs';

describe('SalaAttesaPage', () => {
  let component: SalaAttesaPage;
  let fixture: ComponentFixture<SalaAttesaPage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [SalaAttesaPage],
      imports: [
        IonicModule.forRoot(),
        FormsModule,
        HttpClientTestingModule,
        RouterTestingModule,
      ],
      providers: [realtimeStubProvider],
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
});
