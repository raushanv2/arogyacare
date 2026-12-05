import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';
import { AppModule } from './app/app.module';

function bootstrapAngular(): void {
  platformBrowserDynamic()
    .bootstrapModule(AppModule)
    .catch((err) => console.error(err));
}

if ((window as unknown as { cordova?: unknown }).cordova) {
  document.addEventListener('deviceready', bootstrapAngular, false);
} else {
  bootstrapAngular();
}
