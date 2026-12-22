import { Component, Input } from '@angular/core';
import { MatTooltip } from '@angular/material/tooltip';

import { Citation } from './chat.model';

@Component({
  selector: 'planet-chat-sources',
  templateUrl: './chat-sources.component.html',
  styleUrls: [ './chat-sources.component.scss' ],
  imports: [ MatTooltip ]
})
export class ChatSourcesComponent {
  @Input() citations?: Citation[];
}
