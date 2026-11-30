import { Component } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { MatIconRegistry } from '@angular/material/icon';
import { Router, NavigationError, NavigationStart, RouterOutlet } from '@angular/router';
import { Dir } from '@angular/cdk/bidi';

import { StateService } from '@shared/state.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';

// Chrome, Firefox and Safari word a failed download of a lazy page's code differently, and Safari words the
// index.html nginx serves for a chunk an upgrade removed as a MIME type error
const chunkLoadErrors = [
  'Failed to fetch dynamically imported module', 'error loading dynamically imported module', 'Importing a module script failed',
  'is not a valid JavaScript MIME type'
];

@Component({
  selector: 'planet-app',
  template: `
    <div i18n-dir dir="ltr"><router-outlet></router-outlet></div>
    @if (router.currentNavigation()) {
      <div class="navigation-blocker"></div>
    }
  `,
  imports: [Dir, RouterOutlet]
})
export class AppComponent {
  constructor(
    iconRegistry: MatIconRegistry,
    sanitizer: DomSanitizer,
    public router: Router,
    private stateService: StateService,
    private planetMessageService: PlanetMessageService
  ) {
    iconRegistry.addSvgIcon(
      'myLibrary',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/library.svg'));
    iconRegistry.addSvgIcon(
      'myCourses',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/school.svg'));
    iconRegistry.addSvgIcon(
      'myLife',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/selfimprovement.svg'));
    iconRegistry.addSvgIcon(
      'myTeams',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/group.svg'));
    iconRegistry.addSvgIcon(
      'feedback',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/feedback.svg'));
    iconRegistry.addSvgIcon(
      'feedbacklist',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/feedbacklist.svg'));
    iconRegistry.addSvgIcon(
      'logout',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/logout.svg'));
    iconRegistry.addSvgIcon(
      'usersettings',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/settings.svg'));
    iconRegistry.addSvgIcon(
      'male',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/male.svg'));
    iconRegistry.addSvgIcon(
      'female',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/female.svg'));
    iconRegistry.addSvgIcon(
      'other',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/other.svg'));
    iconRegistry.addSvgIcon(
      'home',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/home.svg'));
    iconRegistry.addSvgIcon(
      'pin',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/pin.svg'));
    iconRegistry.addSvgIcon(
      'unpin',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/unpin.svg'));
    iconRegistry.addSvgIcon(
      'instagram',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/instagram.svg'));
    iconRegistry.addSvgIcon(
      'facebook',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/facebook.svg'));
    iconRegistry.addSvgIcon(
      'whatsapp',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/whatsapp.svg'));
    iconRegistry.addSvgIcon(
      'discord',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/discord.svg'));
    iconRegistry.addSvgIcon(
      'x',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/x.svg'));
    iconRegistry.addSvgIcon(
      'youtube',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/youtube.svg'));
    iconRegistry.addSvgIcon(
      'tiktok',
      sanitizer.bypassSecurityTrustResourceUrl('assets/icons/tiktok.svg'));

    this.router.events.subscribe(event => {
      if (event instanceof NavigationStart) {
        this.stateService.requestData('configurations', 'local');
      }
      if (event instanceof NavigationError && chunkLoadErrors.some(text => event.error?.message?.includes(text))) {
        this.planetMessageService.showReload();
      }
    });
  }
}
