import {ticketFontCSS} from 'virtual:invitro-typography';
import backdrop from './assets/ticket-kv.jpg?inline';
import {ticketArtwork} from './ticket-art';

export function standaloneTicket(number: string, name = '', earned = false, region = '', showBroadcastDetails = true) {
  return ticketArtwork({number, name, earned, region, showBroadcastDetails, backdrop, embeddedFontCSS:ticketFontCSS});
}
