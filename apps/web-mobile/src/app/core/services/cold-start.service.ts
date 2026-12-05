import { Injectable, NgZone } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class ColdStartService {
  private readonly wakingUpSubject = new BehaviorSubject<boolean>(false);
  public readonly isWakingUp$ = this.wakingUpSubject.asObservable();

  constructor(private readonly zone: NgZone) {}

  setWakingUp(value: boolean): void {
    if (this.wakingUpSubject.value !== value) {
      this.zone.run(() => this.wakingUpSubject.next(value));
    }
  }
}
