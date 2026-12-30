# US-15: Several controllers

> **Plane:** VLS-25 · priority: medium · labels: feature, area/api, area/mobile, area/web

**As a** garden owner with more than one controller, **I want** to choose which one I am looking at, **so that** I can water every garden from
one account.

## Scope

In:

- Adding more controllers to an account.
- Choosing the controller on Home and Schedule. Garden lists all of them by location.

Out:

- One schedule across several controllers.
- Removing a controller from an account, or giving it to another.

## Acceptance criteria

1. **Add.** Given my account has a controller, when I choose "Add a controller" on Garden, then the setup adds another one and leaves the first
   as it is.
2. **One controller.** Given my account has one, then Home and Schedule look as before, without a choice.
3. **Choose.** Given it has several, then Home and Schedule name the controller and its location, and I can switch with two taps.
4. **Remembered.** When I open the app again on the same device, then the controller I chose last is shown.
5. **Same one everywhere.** When I switch on Home, then Schedule shows the same controller.
6. **Stop.** Given water runs at a controller I am not looking at, then Home says so and takes me there. "Stop all" names the controller that
   it stops.
7. **Each by its own clock.** Given two locations in different time zones, then each controller's times are local to its location.
8. **Moving.** Then I can move each controller to another location on its own.
9. **Gone.** Given the chosen controller is no longer in my account, then the first one is shown.

## API

`POST /devices` no longer answers `device_exists` when the account has a controller. So that a repeated request doesn't add a second one, it needs
an `Idempotency-Key`, as commands do. `GET /devices` and the stream already hold all controllers.

## Screens

- Home and Schedule: a control with the controller's name below the bar, only with several.
- Garden: a card for each controller, grouped by location.

## Data

No new tables. The rule of one controller per account goes. The choice is kept on the phone or in the browser.

## Security notes

- Every request names its controller, and the API checks that it belongs to the account.

## What stops the water

As today: "Stop all" for a controller, the time of each zone, and the controller's own limit of 2 hours.

## Tasks

API

- [ ] More than one per account, safe to repeat; tests

Shared client

- [ ] The chosen controller in the dashboard source; demo with two; tests

Mobile

- [ ] Choice on Home and Schedule, Garden by location, setup adds another; tests

Web

- [ ] Choice on Home and Schedule, Garden by location; tests

## Depends on

- US-14
