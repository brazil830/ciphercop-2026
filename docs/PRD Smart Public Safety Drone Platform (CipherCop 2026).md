## PRD: Smart Public Safety Drone Platform (CipherCop 2026)

N ov 18, 2026 · @Varshan Vs

## Overview

This platform lets a police control room turn a walkie-talkie call, CCTV feed or public tip into a drone dispatch and a map-based report. It is built for CipherCop 2026, Track 1: Drone Surveillance & Geospatial Mapping.

Problem. At crowds, protests and crime scenes, officers need to know where something is happening and how serious it is before they arrive. That information is scattered across radio calls, cameras and public reports.

Product. One system that converts those signals into coordinates, estimates crowd density, sends a drone to the spot, and returns a scenario-specific report to the control room and field officers.

Audience. The police, as set by the Ministry of Home Affairs hackathon. It is not a public- facing app.

## Goals and non-goals

The build must show one working path from signal to drone report for each of three scenarios.

## Goals

- Turn every input signal into map coordinates automatically

- Estimate crowd density from CCTV and cell-tower data

- Send a drone to the location and return a report for the scenario (crowd, protest or crime scene)

- Use facial recognition only at crime scenes

- Show a working end-to-end demo at the finals, 30 Nov to 1 Dec 2026

## Non-goals

- Building drone hardware (an assumption, see open questions)

- Facial recognition on crowds or protests

- Automatic enforcement; officers always decide

- Replacing the police's existing command systems


## Users

The main user is a control room operator who needs one screen to see, decide and dispatch.

| User | Role in the system | Needs |
| --- | --- | --- |
| Control room | Primary user | One map with alerts, density and |
| operator |   | drone status; one-click dispatch |
| Field officer | Sends walkie-talkie input, | Short, clear information on location, |
|   | receives the report | crowd size and risk |
| Supervisor | Approves sensitive actions | Approve facial recognition use, |
|   |   | review the audit log |

## Scenarios

Crowd and protest use three of the four modules; only the crime scene uses all four, including facial recognition.

| Scenario Drone Live law and |   |   | Geospatial | Facial | Report returned |
| --- | --- | --- | --- | --- | --- |
|   |   | order | intelligence | recognition |   |
| Crowd | Yes | Yes | Yes | No | Solution and density |
| Protest | Yes | Yes | Yes | No | Protest information, solution and |
|   |   |   |   |   | density |
| Crime | Yes | Yes | Yes | Yes | Secured perimeter, scene details, |
| scene |   |   |   |   | info sent to officers |


## Workflow

## Three input signals feed one pipeline that splits into three scenario responses

Facial recognition runs only in the crime scene branch, after supervisor approval.

workflow · 3 inputs, 3 scenario branches

A walkie-talkie call, CCTV feed or public tip becomes coordinates and density, then the system picks the crowd, protest or crime scene response and sends the drone.

## Input sources and priority

Three sources feed the system, ranked by how much the system trusts them.

| Priority Source | Used for |
| --- | --- |
| 1 | Police walkie-talkie Reported location and incident type; starts the |
|   | pipeline |
| 2 CCTV | Crowd density at the location |
| 3 Public info | Extra context such as tips and public reports |

Crowd density is also estimated from cell-tower data and compared with the CCTV estimate. When sources disagree, the higher-priority source wins.

## Functional requirements

P0 must work in the demo, P1 should, P2 only if time allows.


| ID | Requirement | Priority |
| --- | --- | --- |
| FR1 | Take a walkie-talkie report (speech to text) and | P0 |
|   | extract location and incident type |   |
| FR2 Convert any input to coordinates and plot it on the |   | P0 |
|   | map |   |
| FR3 Estimate crowd density from CCTV video |   | P0 |
| FR4 Estimate density from cell-tower data (simulated |   | P1 |
|   | data in the demo) |   |
| FR5 Classify the incident as crowd, protest or crime |   | P0 |
|   | scene |   |
| FR6 Dispatch a drone to the coordinates (simulated |   | P0 |
|   | drone in the demo) |   |
| FR7 Analyse the drone feed for density and the |   | P0 |
|   | problem, and suggest a solution |   |
| FR8 Protest: extract protest information, return |   | P1 |
|   | solution and density |   |
| FR9 Crime scene: mark the perimeter, extract scene |   | P1 |
|   | details, send info to officers |   |
| FR10 Crime scene: match faces against an authorised |   | P2 |
|   | watchlist, only after supervisor approval |   |
| FR11 Live control room map with layers, alerts and drone |   | P0 |
|   | status |   |
| FR12 Audit log of every dispatch, match and approval |   | P1 |

## Privacy and safeguards

Facial recognition is limited to crime scenes, and a human approves every action. This matters because Delhi Police told the High Court in 2019 that its system's accuracy was about 2% (The Quint), and India has no dedicated law for it yet (Panoptic). [URL 🔗](https://www.thequint.com/tech-and-auto/can-facial-recognition-technology-identify-farmer-protesters)

- Facial recognition runs only in the crime scene scenario, against an authorised watchlist

- Faces in crowd and protest footage are not identified

- A match is a lead for an officer to verify, never an automatic decision


- A supervisor approves facial recognition use; every dispatch, match and approval is logged

- Retention period for footage and match data: to be decided

## Tech stack

The proposed stack uses common open-source tools so the team can build fast.

| Layer | Proposed choice | Purpose |
| --- | --- | --- |
| Video input | OpenCV, RTSP or webcam | CCTV and drone feeds |
| Detection and | YOLO plus a crowd-counting model | People count and density |
| density |   |   |
| Speech to text | Whisper | Walkie-talkie report to text, |
|   |   | then location |
| Face recognition | InsightFace (ArcFace) | Crime scene only |
| Geospatial | PostGIS, H3 grid, MapLibre | Map layers and hotspots |
| Backend | Python FastAPI with WebSockets | Real-time events and |
|   |   | dispatch |
| Dashboard | React | Control room screen |
| Drone | Simulated flight path; real drone over | Dispatch demo |
|   | RTMP if available |   |

## MVP scope and timeline

The MVP is the crowd scenario end to end; protest and crime scene are added after it works.

- 1. 18 Nov: register on the official site (recommended deadline)

- 2. 20 Nov, screening 1: idea and PRD; show the crowd flow design

- 3. 25 Nov, screening 2: working crowd scenario with the live map and a simulated drone

- 4. 30 Nov to 1 Dec, finals in Hyderabad: all three scenarios in a live demo

The organisers have not published what each screening round requires.


## Success metrics

The demo succeeds if all three scenarios run end to end and every safeguard holds.

| Metric | Target |
| --- | --- |
| Time from input to drone dispatch | Under 60 seconds in the demo (proposed) |
| Scenarios working end to end | 3 of 3 (crowd, protest, crime scene) |
| Facial recognition runs outside crime scenes 0 |   |
| Dispatches, matches and approvals logged | 100% |

## Risks and open questions

The biggest risks are facial recognition errors and the short time before screening 1.

| Risk | Mitigation |
| --- | --- |
| Facial recognition errors or bias Watchlist only, show a confidence score, officer |   |
|   | verifies every match |
| Cell-tower data is hard to get | Use simulated data and state the assumption in the |
|   | pitch |
| No real drone available | Simulated drone and recorded aerial footage |
| Three days to screening 1 | Build the crowd scenario first |

## Open questions

- Is a software prototype with simulated drone feeds acceptable? (ask cdtshyderabad@nic.in)

- What do screening 1 and screening 2 require?

- Will the organisers provide datasets or APIs?

- Is simulated cell-tower data acceptable for the demo?
