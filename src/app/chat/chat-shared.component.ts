import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';

import { AiChatService } from '@shared/ai/ai-chat.service';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { TimeAgoPipe } from '@shared/text/time-ago.pipe';

import { SharedChat } from './chat.model';
import { ChatSourcesComponent } from './chat-sources.component';

@Component({
  templateUrl: './chat-shared.component.html',
  styleUrls: [ './chat-shared.component.scss' ],
  imports: [ ChatSourcesComponent, MatButton, MatIcon, PlanetMarkdownComponent, TimeAgoPipe ]
})
export class ChatSharedComponent implements OnInit {
  shareId: string;
  sharedChat?: SharedChat | null;
  loadFailed = false;

  constructor(
    private chatService: AiChatService,
    private route: ActivatedRoute
  ) {}

  ngOnInit() {
    this.shareId = this.route.snapshot.paramMap.get('shareId');
    this.chatService.getSharedChat(this.shareId).subscribe({
      next: (sharedChat) => {
        this.sharedChat = sharedChat;
      },
      error: (error) => {
        this.sharedChat = null;
        this.loadFailed = error.status !== 404;
      }
    });
  }

  continueAsCopy() {
    this.chatService.continueSharedChat({ shareId: this.shareId, turns: this.sharedChat.turns });
  }
}
