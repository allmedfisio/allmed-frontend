import { ComponentFixture, TestBed } from '@angular/core/testing';
import { IonicModule } from '@ionic/angular';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { QuillModule } from 'ngx-quill';

import { TicketConfigPage } from './ticket-config.page';
import { realtimeStubProvider } from 'src/app/testing/test-stubs';

describe('TicketConfigPage', () => {
  let component: TicketConfigPage;
  let fixture: ComponentFixture<TicketConfigPage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [TicketConfigPage],
      imports: [
        IonicModule.forRoot(),
        FormsModule,
        ReactiveFormsModule,
        QuillModule.forRoot(),
        HttpClientTestingModule,
        RouterTestingModule,
      ],
      providers: [realtimeStubProvider],
    }).compileComponents();

    fixture = TestBed.createComponent(TicketConfigPage);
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
