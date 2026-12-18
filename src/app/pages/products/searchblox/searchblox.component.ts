import { Component } from '@angular/core';
import { SidebarComponent } from '../sidebar/sidebar.component';
import { CommonModule } from '@angular/common';
import { InnerbannerComponent } from '../../../components/innerbanner/innerbanner.component';
import { APP_CONFIG } from '../../../config/config-app';

@Component({
  selector: 'app-searchblox',
  standalone: true,
  imports: [SidebarComponent, CommonModule, InnerbannerComponent],
  templateUrl: './searchblox.component.html',
  styleUrl: './searchblox.component.scss'
})
export class SearchbloxComponent {
  isActive: boolean = false;
  toggleSidebar() {
    this.isActive = !this.isActive;
  }
  readonly loginUrl = APP_CONFIG.agenUrl;
}
