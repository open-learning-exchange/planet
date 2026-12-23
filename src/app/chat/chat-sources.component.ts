import { NgTemplateOutlet } from '@angular/common';
import { Component, Input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';

import { Citation } from './chat.model';

@Component({
  selector: 'planet-chat-sources',
  templateUrl: './chat-sources.component.html',
  styleUrls: [ './chat-sources.component.scss' ],
  imports: [ MatIcon, MatTooltip, NgTemplateOutlet ]
})
export class ChatSourcesComponent {
  @Input() citations?: Citation[];
  readonly previewCount = 3;
  open = false;
}
