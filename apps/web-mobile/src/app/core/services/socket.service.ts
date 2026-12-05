import { Injectable, NgZone, OnDestroy } from '@angular/core';
import { QueueUpdateEvent } from '@clinic/shared-types';
import { Subject } from 'rxjs';
import { io, Socket } from 'socket.io-client';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class SocketService implements OnDestroy {
  private socket: Socket | null = null;
  private readonly queueUpdatesSubject = new Subject<QueueUpdateEvent>();
  public readonly queueUpdates$ = this.queueUpdatesSubject.asObservable();

  constructor(
    private readonly authService: AuthService,
    private readonly zone: NgZone
  ) {}

  connect(): void {
    const token = this.authService.accessToken;
    if (!token || this.socket?.connected) return;

    this.socket = io(environment.socketUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
    });

    this.socket.on('queue:updated', (event: QueueUpdateEvent) => {
      this.zone.run(() => {
        this.queueUpdatesSubject.next(event);
      });
    });
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
  }

  ngOnDestroy(): void {
    this.disconnect();
  }
}
