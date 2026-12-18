import { ComponentFixture, TestBed } from '@angular/core/testing';
import { IonicModule } from '@ionic/angular';
import { FormsModule } from '@angular/forms';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';

import { SalaAttesaPage, layoutColumns } from './sala-attesa.page';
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

  it('calcola la griglia in base al numero di medici', () => {
    const landscape = { width: 1920, height: 1080 };
    const portrait = { width: 1080, height: 1920 };
    expect(layoutColumns(0, landscape.width, landscape.height)).toBe(1);
    expect(layoutColumns(3, landscape.width, landscape.height)).toBe(1);
    expect(layoutColumns(4, landscape.width, landscape.height)).toBe(2);
    expect(layoutColumns(6, landscape.width, landscape.height)).toBe(3);
    expect(layoutColumns(6, portrait.width, portrait.height)).toBe(2);
    expect(layoutColumns(7, landscape.width, landscape.height)).toBe(3);
    expect(layoutColumns(10, landscape.width, landscape.height)).toBe(4);
  });
});
