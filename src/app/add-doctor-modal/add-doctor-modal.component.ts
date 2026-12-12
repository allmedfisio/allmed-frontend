import { Component, OnInit } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { DoctorList, DoctorService } from '../services/doctor.service';

@Component({
  selector: 'app-add-doctor-modal',
  templateUrl: './add-doctor-modal.component.html',
  styleUrls: ['./add-doctor-modal.component.scss'],
  standalone: false,
})
export class AddDoctorModalComponent implements OnInit {
  selectedDoctor: DoctorList | null = null;
  assignedStudy?: string;
  studies: string[] = [
    'Studio 1',
    'Studio 2',
    'Studio 3',
    'Studio 4',
    'Studio 5',
    'Studio 6',
    'Palestra',
  ];
  doctors: DoctorList[] = [];

  constructor(
    private doctorService: DoctorService,
    private modalCtrl: ModalController
  ) {}

  ngOnInit() {
    this.doctorService.getDoctorList().subscribe({
      next: (list) => {
        this.doctors = this.sortByLastName(list);
      },
      error: (err) => {
        console.error('Errore caricamento lista medici:', err);
        this.doctors = [];
      },
    });
  }

  private extractLastName(fullName: string): string {
    const withoutPrefix = fullName
      .replace(/^(Dott\.|Dott\.ssa|D\.O\.|Dottore|Dottoressa)\s+/i, '')
      .trim();
    const parts = withoutPrefix.split(/\s+/);
    return parts[0] || fullName;
  }

  private sortByLastName(list: DoctorList[]): DoctorList[] {
    return [...list].sort((a, b) =>
      this.extractLastName(a.name).localeCompare(
        this.extractLastName(b.name),
        'it',
        { sensitivity: 'base' },
      ),
    );
  }

  onDoctorChange() {
    this.assignedStudy = this.selectedDoctor?.study ?? undefined;
  }

  dismiss() {
    this.modalCtrl.dismiss();
  }

  addDoctor() {
    if (!this.selectedDoctor || !this.assignedStudy) return;
    this.doctorService
      .addDoctor(
        this.selectedDoctor.name,
        this.assignedStudy,
        this.selectedDoctor.medistudio_doctor_id,
      )
      .subscribe({
        next: (newDoctor) => {
          this.modalCtrl.dismiss({ doctor: newDoctor });
        },
        error: (err) => console.error(err),
      });
  }
}
