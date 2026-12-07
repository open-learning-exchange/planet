import { FormBuilder } from '@angular/forms';
import { Subject, of } from 'rxjs';
import { vi } from 'vitest';

import { DeviceType } from '@shared/ui/device-info.service';
import { Conversation } from '../chat.model';
import { ChatSidebarComponent } from './chat-sidebar.component';

describe('ChatSidebarComponent', () => {
  const sampleConversation: Conversation = {
    _id: 'conv-1',
    _rev: '1-abc',
    user: 'planet',
    conversations: [ { id: '1', query: 'What is OLE?', response: 'Open Learning Exchange' } ],
    title: 'Original title',
    createdDate: 1000,
    updatedDate: 2000,
    shared: true
  };

  const secondConversation: Conversation = {
    _id: 'conv-2',
    _rev: '1-xyz',
    user: 'planet',
    conversations: [ { id: '2', query: 'Hello', response: 'Hi' } ],
    title: 'Second conversation',
    createdDate: 1500,
    updatedDate: 1500
  };

  const createComponent = (conversations: Conversation[] = [ sampleConversation, secondConversation ]) => {
    const chatService = {
      newChatAdded$: new Subject<void>(),
      toggleAIService$: new Subject<string>(),
      listConversations: vi.fn().mockReturnValue(of(conversations)),
      updateConversation: vi.fn().mockReturnValue(of({ ...sampleConversation, _rev: '2-def', title: 'Renamed title' })),
      sendNewChatSelectedSignal: vi.fn(),
      setChatAIProvider: vi.fn(),
      getChatAIProvider: vi.fn(),
      setSelectedConversationId: vi.fn()
    };
    const deviceInfoService = {
      deviceType: () => DeviceType.DESKTOP,
      isMobile: () => false
    };
    const searchService = {
      recordSearch: vi.fn()
    };
    const component = new ChatSidebarComponent(
      chatService as any,
      deviceInfoService as any,
      { open: vi.fn() } as any,
      new FormBuilder().nonNullable,
      searchService as any
    );
    component.ngOnInit();
    return { component, chatService };
  };

  it('sends only the new title and emits it when renaming the selected conversation', () => {
    const { component, chatService } = createComponent();

    component.selectConversation(sampleConversation);
    expect(chatService.setSelectedConversationId).toHaveBeenCalledWith({
      _id: 'conv-1',
      _rev: '1-abc',
      title: 'Original title'
    });

    component.titleForm['conv-1'].controls.title.setValue('Renamed title');
    component.isEditing = true;
    component.submitTitle(sampleConversation);

    expect(chatService.updateConversation).toHaveBeenCalledWith('conv-1', { title: 'Renamed title' });
    expect(chatService.setSelectedConversationId).toHaveBeenLastCalledWith({
      _id: 'conv-1',
      _rev: '2-def',
      title: 'Renamed title'
    });
    expect(component.isEditing).toBe(false);
  });

  it('resets edit mode when selecting a different conversation', () => {
    const { component } = createComponent();

    component.selectConversation(sampleConversation);
    component.isEditing = true;

    component.selectConversation(secondConversation);
    expect(component.isEditing).toBe(false);
    expect(component.selectedConversation?._id).toBe('conv-2');
  });

  it('resets the title form control and exits edit mode when cancelling title edit', () => {
    const { component, chatService } = createComponent();

    component.isEditing = true;
    component.titleForm['conv-1'].controls.title.setValue('Unsaved draft');
    component.cancelEditTitle(sampleConversation);

    expect(component.isEditing).toBe(false);
    expect(component.titleForm['conv-1'].controls.title.value).toBe('Original title');
    expect(chatService.updateConversation).not.toHaveBeenCalled();
  });

  it('keeps the active search when the list reloads after a rename', () => {
    const { component } = createComponent();

    component.onSearchChange('Second');
    component.submitTitle(secondConversation);

    expect(component.filteredConversations.map(({ _id }) => _id)).toEqual([ 'conv-2' ]);
  });

  it('restores filteredConversations in memory without refetching when clearing search', () => {
    const { component, chatService } = createComponent([ sampleConversation ]);
    chatService.listConversations.mockClear();

    component.onSearchChange('nonexistent');
    expect(component.filteredConversations).toEqual([]);

    component.resetFilter();
    expect(component.filteredConversations).toEqual([ sampleConversation ]);
    expect(chatService.listConversations).not.toHaveBeenCalled();
  });
});
