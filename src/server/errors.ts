/** A problem we can explain to the person who hit it. Anything else is logged and shown as a generic failure. */
export class Refused extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "Refused";
  }
}
