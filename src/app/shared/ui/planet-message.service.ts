import { Injectable } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';

import { truncateText } from '@shared/utils';

@Injectable({
  providedIn: 'root'
})
export class PlanetMessageService {
  constructor(
    private snackBar: MatSnackBar
  ) { }

  showMessage(message: string) {
    const truncatedMessage = truncateText(message, 47);
    this.snackBar.open(truncatedMessage, undefined, {
      duration: 3000,
    });
  }

  showAlert(message: string) {
    this.snackBar.open(message, 'X', {
      duration: 10000
    });
  }

  showUndo(message: string) {
    return this.snackBar.open(message, $localize`Undo`, {
      duration: 10000
    }).onAction();
  }

  showReload() {
    this.snackBar.open($localize`Part of Planet could not be downloaded`, $localize`Reload`)
      .onAction().subscribe(() => location.reload());
  }

}
