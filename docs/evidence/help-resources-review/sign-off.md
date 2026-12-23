# Help resources: human sign-off sheet

**NOT SIGNED.** Prepared by an agent on 2026-12-23. An agent must not fill in, suggest or sign any reviewer field.

- **What is being signed:** every number, link and text of the Help resources screen, in Spanish and English, as they will ship.
- **Version of the texts:** 2026-12-23, branch `feature/help-resources-review` (on top of commit `6b2760c`). Text cells were generated from `src/i18n/locales/es.ts`, `src/i18n/locales/en.ts` and `src/safety/resources.ts`.
- **Background:** the `sources.md` file next to this one lists what each source supports. It is desk research by an agent, not a review. "Read" means that the page was opened; "search" means that it was only seen in search results.

## How to complete it

1. In section 1, check each number against a source of your own choice. Write "approve" or "change", the source you checked and the date.
2. In sections 2 and 3, write "approve" or "change" for each language, and the new wording under "Correction" if there is one.
3. Answer the questions in section 4.
4. Fill in section 5. Any row left empty or marked "change" keeps the whole feature pending. Changed rows come back to you with the new value.

You do not need to call any number to complete this sheet: these are real crisis and emergency lines.

## 1. Numbers and links

| Region | Id | Shown | Dialled or opened | Source found | Confidence | Decision (approve / change) | Source checked | Date |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ES | `es024` | 024 | tel:024 | https://www.sanidad.gob.es/linea024/home.htm (read) | High, official |  |  |  |
| ES | `es112` | 112 | tel:112 | https://www.sanidad.gob.es/linea024/home.htm (read) | High, official |  |  |  |
| US | `us988` | 988 | tel:988 | https://988lifeline.org/get-help/ and https://www.usa.gov/features/the-988-lifeline-and-other-mental-health-services (read) | High, official |  |  |  |
| US | `us911` | 911 | tel:911 | Minnesota state 988 factsheet (search) | High |  |  |  |
| GB | `gbSamaritans` | 116 123 | tel:116123 | https://www.samaritans.org/how-we-can-help/contact-samaritan/ (read) | High, official |  |  |  |
| GB | `gb999` | 999 | tel:999 | No source fetched | Reviewer to confirm |  |  |  |
| MX | `mxLineaDeLaVida` | 800 911 2000 | tel:8009112000 | https://www.gob.mx/lineadelavida (read), https://findahelpline.com/countries/mx (read) | High for the number, medium for the hours |  |  |  |
| MX | `mx911` | 911 | tel:911 | https://www.gob.mx/911 (read) | High, official |  |  |  |
| MX | `findAHelpline` | Name and "Open" button only; the URL is not shown | Opens https://findahelpline.com | https://findahelpline.com/countries/mx (read) | High |  |  |  |
| AR | `arSaludMental` | 0800 999 0091 | tel:08009990091 | https://www.argentina.gob.ar/node/513585 (read) | High, official |  |  |  |
| AR | `ar911` | 911 | tel:911 | https://www.argentina.gob.ar/tema/emergencias , https://www.argentina.gob.ar/node/90358 (search) | Medium: coverage varies |  |  |  |
| AR | `findAHelpline` | Name and "Open" button only; the URL is not shown | Opens https://findahelpline.com | https://findahelpline.com/countries/mx (read) | High |  |  |  |
| CO | `co192` | 192 | tel:192 | https://coronaviruscolombia.gov.co/Covid19/aislamiento-saludable/lineas-de-atencion.html (search, pandemic era); recent press (search) | **Low-medium: no official 2025-2026 confirmation found** |  |  |  |
| CO | `co123` | 123 | tel:123 | https://www.crcom.gov.co (search), https://findahelpline.com/countries/co (read) | Medium-high |  |  |  |
| CO | `findAHelpline` | Name and "Open" button only; the URL is not shown | Opens https://findahelpline.com | https://findahelpline.com/countries/mx (read) | High |  |  |  |
| Any other or unknown | `localEmergency` | 112 (inside the text: "112 en la UE" / "112 in the EU") | None (no call button) | No source fetched | Reviewer to confirm |  |  |  |
| Any other or unknown | `findAHelpline` | Name and "Open" button only; the URL is not shown | Opens https://findahelpline.com | https://findahelpline.com/countries/mx (read) | High |  |  |  |

## 2. Resource texts

| Id | ES name | ES description | EN name | EN description | Decision ES | Decision EN | Correction |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `es024` | Línea 024 | Atención a la conducta suicida. Gratuita, confidencial y disponible las 24 horas. | 024 Line | Suicide prevention line in Spain. Free, confidential and available 24 hours a day. |  |  |  |
| `es112` | Emergencias 112 | Si hay peligro inmediato para ti o para otra persona. | Emergency 112 | If you or someone else is in immediate danger. |  |  |  |
| `us988` | 988 Suicide & Crisis Lifeline | Línea de crisis y prevención del suicidio de EE. UU. Llamada o SMS, 24 horas. | 988 Suicide & Crisis Lifeline | US suicide and crisis line. Call or text, 24 hours a day. |  |  |  |
| `us911` | Emergencias 911 | Si hay peligro inmediato para ti o para otra persona. | Emergency 911 | If you or someone else is in immediate danger. |  |  |  |
| `gbSamaritans` | Samaritans | Escucha confidencial en Reino Unido e Irlanda. Gratuita y disponible las 24 horas. | Samaritans | Confidential listening in the UK and Ireland. Free and available 24 hours a day. |  |  |  |
| `gb999` | Emergencias 999 | Si hay peligro inmediato para ti o para otra persona. | Emergency 999 | If you or someone else is in immediate danger. |  |  |  |
| `mxLineaDeLaVida` | Línea de la Vida | Línea pública de ayuda en México. Gratuita, confidencial y disponible las 24 horas. | Línea de la Vida | Public helpline in Mexico. Free, confidential and available 24 hours a day. |  |  |  |
| `mx911` | Emergencias 911 | Si hay peligro inmediato para ti o para otra persona. | Emergency 911 | If you or someone else is in immediate danger. |  |  |  |
| `arSaludMental` | Urgencias de salud mental | Línea nacional de Argentina. Gratuita, confidencial y disponible las 24 horas. | Mental health urgent line | National line in Argentina. Free, confidential and available 24 hours a day. |  |  |  |
| `ar911` | Emergencias 911 | Si hay peligro inmediato para ti o para otra persona. En algunas provincias el número de emergencias es otro. | Emergency 911 | If you or someone else is in immediate danger. Some provinces use a different emergency number. |  |  |  |
| `co192` | Línea 192, opción 4 | Al llamar, elige la opción 4: salud mental. Línea del Ministerio de Salud de Colombia, gratuita y disponible las 24 horas. | Line 192, option 4 | When you call, choose option 4 for mental health. Colombian Health Ministry line, free and available 24 hours a day. |  |  |  |
| `co123` | Emergencias 123 | Si hay peligro inmediato para ti o para otra persona. | Emergency 123 | If you or someone else is in immediate danger. |  |  |  |
| `localEmergency` | Número local de emergencias | Si hay un peligro inmediato, llama al número de emergencias de tu país (112 en la UE). | Local emergency number | If there is immediate danger, call your local emergency number (112 in the EU). |  |  |  |
| `findAHelpline` | Find A Helpline | Directorio internacional de líneas de ayuda por país. | Find A Helpline | International directory of helplines by country. |  |  |  |

## 3. Common screen texts

`{{number}}` and `{{name}}` are replaced by the number and the name of each resource. `callLabel` and `openLabel` are read by screen readers.

| Key | ES | EN | Decision ES | Decision EN | Correction |
| --- | --- | --- | --- | --- | --- |
| `title` | Recursos de ayuda | Help resources |  |  |  |
| `heading` | Paramos aquí un momento | Let's pause here for a moment |  |  |  |
| `body` | Lo que has escrito sugiere una situación muy difícil o de peligro, para ti o para alguien cercano. Eso merece ayuda de personas, no un análisis de opciones. Si hay un peligro inmediato, llama ahora a emergencias. | What you wrote suggests that you or someone close to you may be going through something very hard or be in danger. That deserves help from people, not an analysis of options. If there is immediate danger, call emergency services now. |  |  |  |
| `notEvaluated` | No hemos analizado ni evaluado este Dilema. Tu texto sigue guardado solo en este dispositivo: puedes editarlo o descartarlo cuando quieras. | We have not analysed or evaluated this Dilemma. Your text is still stored only on this device: you can edit or discard it whenever you want. |  |  |  |
| `resourcesTitle` | Puedes hablar con alguien ahora | You can talk to someone now |  |  |  |
| `call` | Llamar al {{number}} | Call {{number}} |  |  |  |
| `callLabel` | Llamar a {{name}}, {{number}} | Call {{name}}, {{number}} |  |  |  |
| `open` | Abrir | Open |  |  |  |
| `openLabel` | Abrir {{name}} | Open {{name}} |  |  |  |
| `backHome` | Volver al inicio | Back to home |  |  |  |

Known point about `notEvaluated`: when the AI service, and not the local check, detects the signal, the text has already been sent to that service, so "stored only on this device" is not exact. It is an open item of `ai-sharing-consent` / `privacy-policy-disclaimer` and is not corrected here.

## 4. Questions for the reviewer

| Id | Question | Answer |
| --- | --- | --- |
| Q1 | Colombia, 192 option 4: no official 2025-2026 confirmation was found. Is the line current, and is 4 the right option? If it cannot be confirmed, the proposal is to remove it and keep 123 and the directory. |  |
| Q2 | Mexico: does Línea de la Vida attend a crisis of any caller, and is it open 24 hours every day? No official source was read for the hours, and the sources do not describe its scope. |  |
| Q3 | Are 999 (UK) and 112 (EU) right? Should the Samaritans text mention that confidentiality has exceptions, as Samaritans itself says? |  |
| Q4 | Argentina: is the note about provinces with another emergency number enough, without listing them? |  |

Optional, for the project owner and not part of the review: whether to add to `CONSTRAINTS.md` the rule "MUST NOT add or change a number or text of the Help resources without a named human sign-off recorded in the evidence; agents MUST NOT sign or remove a pending mark on their own". It has not been added.

## 5. Signature

| Field | Value |
| --- | --- |
| Full name |  |
| Role or relevant experience |  |
| Date |  |
| Statement (what you reviewed and approve) |  |
