import { Injectable, NgZone } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class NetworkStatusService {
  private readonly onlineSubject = new BehaviorSubject<boolean>(this.checkOnline());
  public readonly isOnline$ = this.onlineSubject.asObservable();

  constructor(private readonly zone: NgZone) {
    window.addEventListener('online', () => this.updateStatus(true));
    window.addEventListener('offline', () => this.updateStatus(false));
    document.addEventListener('online', () => this.updateStatus(true), false);
    document.addEventListener('offline', () => this.updateStatus(false), false);
  }

  get isOnline(): boolean {
    return this.onlineSubject.value;
  }

  private checkOnline(): boolean {
    if (navigator.connection && window.Connection) {
      return navigator.connection.type !== window.Connection.NONE;
    }
    return navigator.onLine;
  }

  private updateStatus(status: boolean): void {
    this.zone.run(() => {
      this.onlineSubject.next(status);
    });
  }
}
