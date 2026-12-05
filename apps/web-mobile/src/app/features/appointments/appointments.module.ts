import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SharedModule } from '../../shared/shared.module';
import { QueueBoardComponent } from './queue-board/queue-board.component';

const routes: Routes = [{ path: '', component: QueueBoardComponent }];

@NgModule({
  declarations: [QueueBoardComponent],
  imports: [SharedModule, RouterModule.forChild(routes)],
})
export class AppointmentsModule {}
