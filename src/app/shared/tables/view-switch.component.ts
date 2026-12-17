import { Component, ViewEncapsulation, computed, input, output } from '@angular/core';
import { MatFabButton } from '@angular/material/button';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { DeviceInfoService } from '@shared/ui/device-info.service';

export interface ViewSwitchOption<T extends string = string> {
  value: T;
  label: string;
  icon: string;
}

@Component({
  selector: 'planet-view-switch',
  templateUrl: './view-switch.component.html',
  styleUrls: [ './view-switch.component.scss' ],
  encapsulation: ViewEncapsulation.None,
  imports: [ MatButtonToggleGroup, MatButtonToggle, MatFabButton, MatIcon, MatMenu, MatMenuItem, MatMenuTrigger ]
})
export class ViewSwitchComponent<T extends string = string> {

  readonly views = input.required<ViewSwitchOption<T>[]>();
  readonly value = input.required<T>();
  readonly valueChange = output<T>();
  readonly floating = this.deviceInfoService.isMobile;
  readonly current = computed(() => this.views().find(view => view.value === this.value()));

  constructor(private deviceInfoService: DeviceInfoService) {}

  pick(value: T) {
    if (value !== this.value()) {
      this.valueChange.emit(value);
    }
  }

}
