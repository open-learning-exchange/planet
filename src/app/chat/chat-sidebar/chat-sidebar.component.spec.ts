import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { NEVER, of, Subject, throwError } from 'rxjs';

import { AiChatService } from '@shared/ai/ai-chat.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { SearchService } from '@shared/search/search.service';
import { DeviceInfoService } from '@shared/ui/device-info.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { Conversation, SharedChatCopy } from '../chat.model';
import { ChatSidebarComponent } from './chat-sidebar.component';

describe('ChatSidebarComponent', () => {
  const conversation = (_id: string, updatedDate: number): Conversation =>
    ({ _id, _rev: '1-a', user: 'member', title: `Chat ${_id}`, conversations: [], createdDate: 1, updatedDate });

  let saved: Subject<string>;
  let continued: Subject<SharedChatCopy>;
  let chatService: Record<string, ReturnType<typeof vi.fn> | object>;
  let showAlert: ReturnType<typeof vi.fn>;
  let loading: { start: ReturnType<typeof vi.fn>, stop: ReturnType<typeof vi.fn> };

  const createSidebar = (teamId?: string) => {
    saved = new Subject<string>();
    continued = new Subject<SharedChatCopy>();
    showAlert = vi.fn();
    loading = { start: vi.fn(), stop: vi.fn() };
    chatService = {
      conversationSaved$: saved,
      sharedChatContinued$: continued,
      sendNewChatSelectedSignal: vi.fn(),
      toggleAIService$: NEVER,
      listConversations: vi.fn(() => of([ conversation('a', 3), conversation('b', 2) ])),
      getConversation: vi.fn(),
      updateConversation: vi.fn(),
      setChatAIProvider: vi.fn(),
      setSelectedConversationId: vi.fn()
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AiChatService, useValue: chatService },
        { provide: DeviceInfoService, useValue: { deviceType: signal(0), isMobile: signal(false) } },
        { provide: MatDialog, useValue: {} },
        { provide: DialogsLoadingService, useValue: loading },
        { provide: PlanetMessageService, useValue: { showAlert } },
        { provide: SearchService, useValue: { recordSearch: () => {} } },
        provideRouter([])
      ]
    });
    TestBed.overrideComponent(ChatSidebarComponent, { set: { template: '', imports: [] } });
    const component = TestBed.createComponent(ChatSidebarComponent).componentInstance;
    component.teamId = teamId;
    component.chatWindow = { continueShare: vi.fn(), selectedConversationId: null } as any;
    saved.subscribe((id) => component.chatWindow.selectedConversationId = id);
    component.ngOnInit();
    return component;
  };

  it('continues a share as a new chat, with nothing selected and no provider held', () => {
    const component = createSidebar();
    component.selectedConversation = conversation('a', 3);
    const copy = { shareId: 'share-1', turns: [ { query: 'Hi', response: 'Hello' } ] };

    continued.next(copy);

    expect(component.selectedConversation).toBeNull();
    expect(chatService.sendNewChatSelectedSignal).toHaveBeenCalled();
    expect(chatService.setChatAIProvider).toHaveBeenCalledWith(undefined);
    expect(component.chatWindow.continueShare).toHaveBeenCalledWith(copy);
  });

  it('reads the history once on open', () => {
    createSidebar();

    expect(chatService.listConversations).toHaveBeenCalledTimes(1);
  });

  it('lists the team\'s chats on a team page', () => {
    createSidebar('team-1');

    expect(chatService.listConversations).toHaveBeenCalledWith('team-1');
  });

  it('moves a continued conversation to the top from its saved copy, without reloading the list', () => {
    const component = createSidebar();
    const withTurn = { ...conversation('b', 4), conversations: [ { id: '1', query: 'Hi', response: 'Hello' } ] };
    (chatService.getConversation as ReturnType<typeof vi.fn>).mockReturnValue(of(withTurn));

    saved.next('b');

    expect(component.filteredConversations.map(({ _id }) => _id)).toEqual([ 'b', 'a' ]);
    expect(component.selectedConversation).toBe(withTurn);
    expect(component.isLoading).toBe(false);
    expect(chatService.listConversations).toHaveBeenCalledTimes(1);
    expect(chatService.setSelectedConversationId).toHaveBeenCalledWith({ _id: 'b', title: 'Chat b' });
  });

  it('adds a new conversation at the top, selected and ready to rename', () => {
    const component = createSidebar();
    (chatService.getConversation as ReturnType<typeof vi.fn>).mockReturnValue(of(conversation('c', 5)));

    saved.next('c');

    expect(component.filteredConversations.map(({ _id }) => _id)).toEqual([ 'c', 'a', 'b' ]);
    expect(component.selectedConversation._id).toBe('c');
    expect(component.titleForm.c.controls.title.value).toBe('Chat c');
  });

  it('stays on the chat picked while the saved copy of another loads', () => {
    const component = createSidebar();
    const slow = new Subject<Conversation>();
    (chatService.getConversation as ReturnType<typeof vi.fn>).mockReturnValue(slow);
    saved.next('b');
    component.selectConversation(component.conversations[0]);
    component.chatWindow.selectedConversationId = 'a';

    slow.next(conversation('b', 4));

    expect(component.filteredConversations.map(({ _id }) => _id)).toEqual([ 'b', 'a' ]);
    expect(component.selectedConversation._id).toBe('a');
    expect(chatService.setSelectedConversationId).toHaveBeenLastCalledWith({ _id: 'a', title: 'Chat a' });
  });

  it('keeps updating after a saved conversation fails to load', () => {
    const component = createSidebar();
    (chatService.getConversation as ReturnType<typeof vi.fn>)
      .mockReturnValueOnce(throwError(() => new Error('502')))
      .mockReturnValueOnce(of(conversation('b', 4)));

    saved.next('a');
    saved.next('b');

    expect(component.filteredConversations.map(({ _id }) => _id)).toEqual([ 'b', 'a' ]);
  });

  it('leaves a course chat out of the list', () => {
    const component = createSidebar();
    (chatService.getConversation as ReturnType<typeof vi.fn>).mockReturnValue(of({ ...conversation('c', 5), context: { courseId: 'x' } }));

    saved.next('c');

    expect(component.filteredConversations.map(({ _id }) => _id)).toEqual([ 'a', 'b' ]);
    expect(component.selectedConversation).toBeNull();
    expect(chatService.setSelectedConversationId).not.toHaveBeenCalled();
  });

  it('keeps the title editor open when a rename fails', () => {
    const component = createSidebar();
    (chatService.updateConversation as ReturnType<typeof vi.fn>).mockReturnValue(throwError(() => new Error('503')));
    const [ first ] = component.conversations;
    component.isEditing = true;
    component.titleForm.a.controls.title.setValue('Renamed');

    component.submitTitle(first);

    expect(component.isEditing).toBe(true);
    expect(first.title).toBe('Chat a');
    expect(showAlert).toHaveBeenCalled();
    expect(loading.start).toHaveBeenCalledTimes(1);
    expect(loading.stop).toHaveBeenCalledTimes(1);
  });

  it('renames the selected conversation and tells the header its new title', () => {
    const component = createSidebar();
    const renamed = { ...conversation('a', 3), _rev: '2-b', title: 'Renamed' };
    (chatService.updateConversation as ReturnType<typeof vi.fn>).mockReturnValue(of(renamed));
    const [ first ] = component.conversations;
    component.selectConversation(first);
    component.isEditing = true;
    component.titleForm.a.controls.title.setValue('Renamed');

    component.submitTitle(first);

    expect(chatService.updateConversation).toHaveBeenCalledWith('a', { title: 'Renamed' });
    expect(chatService.setSelectedConversationId).toHaveBeenLastCalledWith({ _id: 'a', title: 'Renamed' });
    expect(first.title).toBe('Renamed');
    expect(component.isEditing).toBe(false);
    expect(chatService.listConversations).toHaveBeenCalledTimes(1);
  });

  it('selects nothing when a rename finishes after the sidebar closes', () => {
    const component = createSidebar('team-1');
    const renamed = new Subject<Conversation>();
    (chatService.updateConversation as ReturnType<typeof vi.fn>).mockReturnValue(renamed);
    component.selectConversation(component.conversations[0]);
    component.submitTitle(component.conversations[0]);
    (chatService.setSelectedConversationId as ReturnType<typeof vi.fn>).mockClear();

    component.ngOnDestroy();
    renamed.next(conversation('a', 3));

    expect(chatService.setSelectedConversationId).not.toHaveBeenCalled();
    expect(loading.stop).toHaveBeenCalledTimes(1);
  });

  it('resets edit mode when selecting a different conversation', () => {
    const component = createSidebar();
    const [ first, second ] = component.conversations;
    component.selectConversation(first);
    component.isEditing = true;

    component.selectConversation(second);

    expect(component.isEditing).toBe(false);
    expect(component.selectedConversation?._id).toBe('b');
  });

  it('resets the title and exits edit mode when cancelling a title edit', () => {
    const component = createSidebar();
    const [ first ] = component.conversations;
    component.isEditing = true;
    component.titleForm.a.controls.title.setValue('Unsaved draft');

    component.cancelEditTitle(first);

    expect(component.isEditing).toBe(false);
    expect(component.titleForm.a.controls.title.value).toBe('Chat a');
    expect(chatService.updateConversation).not.toHaveBeenCalled();
  });

  it('keeps the active search when a saved conversation moves to the top', () => {
    const component = createSidebar();
    (chatService.getConversation as ReturnType<typeof vi.fn>).mockReturnValue(of({ ...conversation('c', 5), title: 'Zebra facts' }));
    component.onSearchChange('zebra');

    saved.next('c');

    expect(component.filteredConversations.map(({ _id }) => _id)).toEqual([ 'c' ]);
  });

  it('restores the list in memory without refetching when clearing the search', () => {
    const component = createSidebar();

    component.onSearchChange('nonexistent');
    expect(component.filteredConversations).toEqual([]);

    component.resetFilter();
    expect(component.filteredConversations.map(({ _id }) => _id)).toEqual([ 'a', 'b' ]);
    expect(chatService.listConversations).toHaveBeenCalledTimes(1);
  });
});
