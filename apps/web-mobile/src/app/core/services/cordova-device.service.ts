import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class CordovaDeviceService {
  constructor(private readonly http: HttpClient) {}

  get isCordovaAvailable(): boolean {
    return Boolean(window.cordova);
  }

  /**
   * Captures a document/ID image via cordova-plugin-camera and converts it to a File for multipart upload.
   */
  captureDocumentPhoto(): Promise<File> {
    return new Promise((resolve, reject) => {
      if (!navigator.camera) {
        reject(new Error('Cordova Camera plugin is only available on mobile devices'));
        return;
      }

      navigator.camera.getPicture(
        (base64Data: string) => {
          const byteCharacters = atob(base64Data);
          const byteNumbers = new Array<number>(byteCharacters.length);
          for (let i = 0; i < byteCharacters.length; i++) {
            byteNumbers[i] = byteCharacters.charCodeAt(i);
          }
          const blob = new Blob([new Uint8Array(byteNumbers)], { type: 'image/jpeg' });
          const file = new File([blob], `scan-${Date.now()}.jpg`, { type: 'image/jpeg' });
          resolve(file);
        },
        (err: string) => reject(new Error(err || 'Camera capture cancelled')),
        {
          quality: 80,
          destinationType: 0, // DATA_URL
          sourceType: 1, // CAMERA
          encodingType: 0, // JPEG
          correctOrientation: true,
        }
      );
    });
  }

  /**
   * Registers the device for push notifications on Cordova Android/iOS and persists token to the API.
   */
  registerPushNotifications(): void {
    if (!window.PushNotification || !window.cordova) return;

    const push = window.PushNotification.init({
      android: { senderID: 'arogyacare-clinic' },
      ios: { alert: 'true', badge: 'true', sound: 'true' },
    });

    push.on('registration', (data: { registrationId: string }) => {
      const platform = window.cordova?.platformId === 'ios' ? 'IOS' : 'ANDROID';
      this.http
        .post(`${environment.apiUrl}/auth/device-tokens`, {
          platform,
          token: data.registrationId,
        })
        .subscribe({ error: () => void 0 });
    });
  }
}
