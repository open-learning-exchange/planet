/* Structure for inputs = [
 *  {
 *    items: { number, fill? },
 *    label
 *  }
 * ]
 */
import {
  Component, Input, Output, EventEmitter, OnChanges, ViewChildren, ViewChild, AfterViewInit, OnDestroy, ChangeDetectionStrategy
} from '@angular/core';
import { NgClass } from '@angular/common';
import { MatTooltip } from '@angular/material/tooltip';

import { AvatarComponent } from '@shared/ui/avatar.component';
import { TruncateTextPipe } from '@shared/text/truncate-text.pipe';

@Component({
  selector: 'planet-courses-progress-chart',
  templateUrl: 'courses-progress-chart.component.html',
  styleUrls: ['courses-progress-chart.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [MatTooltip, NgClass, AvatarComponent, TruncateTextPipe]
})
export class CoursesProgressChartComponent implements OnChanges, AfterViewInit, OnDestroy {

  @Input() inputs = [];
  @Input() label = '';
  @Input() height = 0;
  @Input() showTotals = true;
  @Input() showAvatar = false;
  @Output() changeData = new EventEmitter<{ set, index }>();
  @Output() clickAction = new EventEmitter<any>();
  @ViewChildren('errorsTotal, errorsIndex') yScrollElements;
  @ViewChild('errorsUserTotal') xScrollElement;
  @ViewChild('errorsUser') dataElement;
  sets: any[] = [];
  horizTotals = [];
  private observer: MutationObserver;

  ngOnChanges() {
    const fillEmptyItems = (items) => [].concat(Array(this.height - items.length).fill(''), items);
    this.sets = this.inputs.map(input => ({
      ...input,
      items: fillEmptyItems(input.items),
      total: input.items.reduce((total, item) => total + (item.number || 0), 0)
    }));
    this.horizTotals = this.sets.reduce(
      (totals, set) => set.items.map((item, index) => ({ count: (item.number || 0) + (totals[index].count), clickable: item.clickable })),
      Array(this.height).fill(0).map(() => ({ count: 0, clickable: false }))
    );
  }

  ngAfterViewInit() {
    this.scrollToBottom();

    const elementToObserve = this.dataElement.nativeElement;
    this.observer = new MutationObserver(() => {
      this.scrollToBottom();
    });

    this.observer.observe(elementToObserve, { childList: true });
  }

  ngOnDestroy() {
    if (this.observer) {
      this.observer.disconnect();
    }
  }

  scrollToBottom() {
    if (this.dataElement && this.dataElement.nativeElement) {
      const element = this.dataElement.nativeElement;
      element.scrollTop = element.scrollHeight;
      this.yScrollElements.forEach((elem) => {
        elem.nativeElement.scrollTop = elem.nativeElement.scrollHeight;
      });
    }
  }

  dataClick(event, set, index) {
    this.changeData.emit({ set, index });
  }

  onDataScroll(event) {
    this.yScrollElements.forEach((elem) => {
      elem.nativeElement.scrollTo(0, event.srcElement.scrollTop);
    });
    this.xScrollElement.nativeElement.scrollTo(event.srcElement.scrollLeft, 0);
  }

  onDataMouseMove(event) {
    if (event.buttons === 1) {
      const element = this.dataElement.nativeElement;
      element.scrollTo(element.scrollLeft - event.movementX, element.scrollTop - event.movementY);
      event.preventDefault();
    }
  }

  labelClick(set, event?: Event) {
    if (event) {
      event.stopPropagation();
      event.preventDefault();
      if ((event as KeyboardEvent).repeat) {
        return;
      }
    }
    this.clickAction.emit(set);
  }

}
