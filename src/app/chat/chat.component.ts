import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatFormField } from '@angular/material/form-field';
import { MatSelect } from '@angular/material/select';
import { FormsModule } from '@angular/forms';
import { MatOption } from '@angular/material/autocomplete';

import { AiChatService } from '@shared/ai/ai-chat.service';

import { AIProvider, ProviderName } from './chat.model';
import { ChatSidebarComponent } from './chat-sidebar/chat-sidebar.component';

@Component({
  selector: 'planet-chat',
  templateUrl: './chat.component.html',
  styleUrls: ['./chat.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [MatToolbar, MatIconButton, MatIcon, MatFormField, MatSelect, FormsModule, MatOption, ChatSidebarComponent]
})
export class ChatComponent implements OnInit {
  activeService?: ProviderName;
  aiServices: AIProvider[] = [];
  displayToggle: boolean;

  constructor(
    private chatService: AiChatService,
    private route: ActivatedRoute,
    private router: Router,
  ) {}

  ngOnInit() {
    this.chatService.listAIProviders().subscribe((providers) => {
      this.aiServices = providers;
      this.activeService = this.aiServices[0]?.name;
      this.displayToggle = this.aiServices.length > 0;
      if (this.activeService) {
        this.chatService.toggleAIServiceSignal(this.activeService);
      }
    });
    this.subscribeToAIService();
  }

  subscribeToAIService() {
    this.chatService.currentChatAIProvider$
      .subscribe((aiService => {
        if (aiService) {
          this.activeService = aiService.name;
          this.toggleAIService();
        }
      }));
  }

  goBack(): void {
    const returnState = history.state?.returnState;
    if (returnState) {
      this.router.navigate([ `${returnState.route}` ]);
      return;
    }
    this.router.navigate([ '/' ], { relativeTo: this.route });
  }

  toggleAIService(): void {
    if (this.activeService) {
      this.chatService.toggleAIServiceSignal(this.activeService);
    }
  }

}
