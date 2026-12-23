import { NgClass } from '@angular/common';
import { Component, Input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';

import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';

import { ChatTurn } from './chat.model';

@Component({
  selector: 'planet-chat-turns',
  templateUrl: './chat-turns.component.html',
  styleUrls: [ './chat-turns.component.scss' ],
  imports: [ MatIcon, MatTooltip, NgClass, PlanetMarkdownComponent ]
})
export class ChatTurnsComponent {
  @Input() turns: ChatTurn[];
}
