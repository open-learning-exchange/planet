import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatFormField } from '@angular/material/form-field';
import { MatSelect } from '@angular/material/select';
import { FormsModule } from '@angular/forms';
import { MatOption } from '@angular/material/autocomplete';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

import { AiChatService } from '@shared/ai/ai-chat.service';

import { AIProvider, ProviderName } from './chat.model';
import { ChatSidebarComponent } from './chat-sidebar/chat-sidebar.component';

@Component({
  selector: 'planet-chat',
  templateUrl: './chat.component.html',
  styleUrls: ['./chat.scss'],
  imports: [MatToolbar, MatIconButton, MatIcon, MatFormField, MatSelect, FormsModule, MatOption, ChatSidebarComponent]
})
export class ChatComponent implements OnInit, OnDestroy {
  activeService?: ProviderName;
  aiServices: AIProvider[] = [];
  displayToggle: boolean;
  private onDestroy$ = new Subject<void>();

  constructor(
    private chatService: AiChatService,
    private route: ActivatedRoute,
    private router: Router,
  ) {}

  ngOnInit() {
    this.chatService.toggleAIService$.pipe(takeUntil(this.onDestroy$)).subscribe((aiService) => {
      this.activeService = aiService;
    });
    this.subscribeToAIService();
    this.chatService.listAIProviders().pipe(takeUntil(this.onDestroy$)).subscribe((providers) => {
      this.aiServices = providers;
      this.displayToggle = providers.length > 0;
      if (providers.length > 0 && !providers.some(({ name }) => name === this.activeService)) {
        this.activeService = providers[0].name;
        this.toggleAIService();
      }
    });
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  subscribeToAIService() {
    this.chatService.currentChatAIProvider$
      .pipe(takeUntil(this.onDestroy$))
      .subscribe((aiService => {
        if (this.aiServices.some(({ name }) => name === aiService?.name)) {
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
