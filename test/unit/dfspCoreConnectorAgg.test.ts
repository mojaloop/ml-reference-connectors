/*****
 License
 --------------
 Copyright © 2017 Mojaloop Foundation
 The Mojaloop files are made available by the Mojaloop Foundation under the Apache License, Version 2.0 (the "License") and you may not use these files except in compliance with the License. You may obtain a copy of the License at
 http://www.apache.org/licenses/LICENSE-2.0
 Unless required by applicable law or agreed to in writing, the Mojaloop files are distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied. See the License for the specific language governing permissions and limitations under the License.

 Contributors
 --------------
 This is the official list of the Mojaloop project contributors for this file.
 Names of the original copyright holders (individuals or organizations)
 should be listed with a '*' in the first column. People who have
 contributed from an organization can be listed under the organization
 that actually holds the copyright for their contributions (see the
 Gates Foundation organization for an example). Those individuals should have
 their names indented and be marked with a '-'. Email address can be added
 optionally within square brackets <email>.

 * Elijah Okello <elijahokello90@gmail.com>
 --------------
 **********/

'use strict';

import { randomUUID } from "crypto";
import { BasicError, coreConnectorServiceFactory, ICbsClient, IHTTPClient} from "../../src";
import { AxiosClientFactory, logger } from "../../src/infra";
import { confirmSendMoneyDTO, merchantPaymentReqDTO, dfspConfig, getTransfersResponseDTO, postAccountsReqDTO, quoteRequestDTO, reserveTransferDTO, sdkInitiateTransferResponseDto, sendMoneyReqDTO, transferNotificationDTO } from "../fixtures";
import { MockCBSClient } from "../mocks";
import { DFSPCoreConnectorAggregate } from "../../src/domain";

export type TBlueBankConfig = {
    BLUE_BANK_URL : string;
    BLUE_BANK_CLIENT_ID: string;
    BLUE_BANK_CLIENT_SECRET: string;
}

const httpClient: IHTTPClient = AxiosClientFactory.createAxiosClientInstance();

if(!dfspConfig.cbs){
    throw new Error("CBS Config must be defined");
}

const cbsClient: ICbsClient = new MockCBSClient<TBlueBankConfig>(dfspConfig.cbs,httpClient,logger);
const coreConnector = coreConnectorServiceFactory({
    cbsClient: cbsClient,
    config: dfspConfig
});

const MSISDN = "883999934";
const IDTYPE = "MSISDN";

describe("DFSP Core Connector Tests", () => {
    beforeAll(async ()=>{
        // Start the Core Connector in DFSP Mode
        await coreConnector.start();
    });

    afterAll(async ()=> {
        await coreConnector.stop();
    });

    describe("Incoming Payments Tests",()=>{
        test("Test Get Parties",async ()=>{
            // Act 
            const res = await coreConnector.dfspCoreConnectorAggregate?.getParties(MSISDN,IDTYPE);
            // Assert
            expect(res?.extensionList).toBeDefined();
            expect(res?.firstName).toEqual("John");
        });
    
        test("Test Quote Requests", async ()=> {
            // Arrange 
            const quoteRequest = quoteRequestDTO(MSISDN);
            // Act
            const res = await coreConnector.dfspCoreConnectorAggregate?.quoteRequest(quoteRequest);
            // Assert
            expect(res?.extensionList).toBeDefined();
            expect(res?.payeeFspFeeAmount).toEqual("2.50");
        });
    
        test("Test Transfers Reserve", async ()=>{
            // Arrange 
            const reserveTransfer = reserveTransferDTO("103");
            // Act
            const res = await coreConnector.dfspCoreConnectorAggregate?.receiveAndReserveTransfer(reserveTransfer);
            //Assert
            expect(res?.transferState).toEqual("RESERVED");
        });
    
        test("Test Transfers Commit", async ()=>{
            // Arrange
            const transferNotification = transferNotificationDTO("COMPLETED");
            // Act
            const res = coreConnector.dfspCoreConnectorAggregate?.updateAndCommitTransferOnPatchNotification(transferNotification,randomUUID());
            // Assert
            expect(await res).resolves;
        });

        test("Test Transfers Commit with status not COMPLETED", async ()=>{
            // Arrange
            const transferNotification = transferNotificationDTO("ERROR_OCCURRED");
            const cbsClientSpy = jest.spyOn(cbsClient,"unreserveFunds");
            // Act
            const res = coreConnector.dfspCoreConnectorAggregate?.updateAndCommitTransferOnPatchNotification(transferNotification,randomUUID());
            // Assert
            try{
                expect(await res).rejects;
            }catch(error: unknown){
                expect(error instanceof BasicError).toEqual(true);
            }
            expect(cbsClientSpy).toHaveBeenCalled();
        });
    });

    describe("Outgoing Payments Tests", ()=>{
        test("Test Send Money P2P", async ()=>{
            if(!coreConnector.sdkClient){
                throw Error("SDK Client undefined in core connector");
            }
            // Arrange 
            const sendMoneyReq = sendMoneyReqDTO();
            coreConnector.sdkClient.initiateTransfer = jest.fn().mockResolvedValueOnce({
                ...sdkInitiateTransferResponseDto(MSISDN, "WAITING_FOR_CONVERSION_ACCEPTANCE")
            });

            coreConnector.sdkClient.updateTransfer =jest.fn().mockResolvedValueOnce({
                ...sdkInitiateTransferResponseDto(MSISDN, "WAITING_FOR_QUOTE_ACCEPTANCE")
            });
            const sdkSpyInitiate = jest.spyOn(coreConnector.sdkClient,"initiateTransfer");
            const sdkSpyUpdate = jest.spyOn(coreConnector.sdkClient,"updateTransfer");
            // Act 
            const res = await coreConnector.dfspCoreConnectorAggregate?.sendMoney(sendMoneyReq,"SEND");
            // Assert
            expect(res).toBeTruthy();
            expect(res?.receiveAmount).toBeDefined();
            expect(sdkSpyInitiate).toHaveBeenCalled();
            expect(sdkSpyUpdate).toHaveBeenCalled();
        }); 

        test("Test Merchant Payment", async ()=>{
            if(!coreConnector.sdkClient){
                throw Error("SDK Client undefined in core connector");
            }
            // Arrange 
            const sendMoneyReq = sendMoneyReqDTO();
            coreConnector.sdkClient.initiateTransfer = jest.fn().mockResolvedValueOnce({
                ...sdkInitiateTransferResponseDto(MSISDN, "WAITING_FOR_QUOTE_ACCEPTANCE")
            });

            coreConnector.sdkClient.updateTransfer =jest.fn().mockResolvedValueOnce({
                ...sdkInitiateTransferResponseDto(MSISDN, "WAITING_FOR_CONVERSION_ACCEPTANCE")
            });
            const sdkSpyInitiate = jest.spyOn(coreConnector.sdkClient,"initiateTransfer");
            const sdkSpyUpdate = jest.spyOn(coreConnector.sdkClient,"updateTransfer");
            // Act 
            const res = await coreConnector.dfspCoreConnectorAggregate?.sendMoney(sendMoneyReq,"RECEIVE");
            // Assert
            expect(res).toBeTruthy();
            expect(res?.receiveAmount).toBeDefined();
            expect(sdkSpyInitiate).toHaveBeenCalled();
            expect(sdkSpyUpdate).toHaveBeenCalled();
        });

        describe("Purpose code and amount type on POST /send-money", ()=>{
            const purposeEntry = { key: "CdtTrfTxInf.Purp.Cd", value: "P2P" };

            // Sends one payment through the aggregate and returns what the connector asked the SDK to do.
            const sendAndCapture = async (
                req: ReturnType<typeof sendMoneyReqDTO>,
                settings: { ALWAYS_SEND_PURPOSE_CODE?: boolean; SEND_MONEY_AMOUNT_TYPE?: "SEND" | "RECEIVE" },
            ) => {
                if(!coreConnector.sdkClient || !coreConnector.dfspCoreConnectorAggregate){
                    throw Error("Core connector not initialised");
                }
                const cbsConfig = coreConnector.dfspCoreConnectorAggregate.cbsConfig;
                const before = { ...cbsConfig };
                Object.assign(cbsConfig, settings);
                const initiate = jest.fn().mockResolvedValueOnce({
                    ...sdkInitiateTransferResponseDto(MSISDN, "WAITING_FOR_QUOTE_ACCEPTANCE")
                });
                coreConnector.sdkClient.initiateTransfer = initiate;
                coreConnector.sdkClient.updateTransfer = jest.fn().mockResolvedValueOnce({
                    ...sdkInitiateTransferResponseDto(MSISDN, "WAITING_FOR_CONVERSION_ACCEPTANCE")
                });
                try {
                    await coreConnector.dfspCoreConnectorAggregate.sendMoney(req, "SEND");
                } finally {
                    delete cbsConfig.ALWAYS_SEND_PURPOSE_CODE;
                    delete cbsConfig.SEND_MONEY_AMOUNT_TYPE;
                    Object.assign(cbsConfig, before);
                }
                return initiate.mock.calls[0][0];
            };

            const withoutBirthDetails = () => {
                const req = sendMoneyReqDTO();
                req.purposeCode = "P2P";
                // A payer with no date and place of birth, as a wallet DFSP would send.
                (req.payer as { DateAndPlaceOfBirth?: unknown }).DateAndPlaceOfBirth = undefined;
                return req;
            };

            test("default: unchanged. SEND, and no extensions when there are no birth details", async ()=>{
                const sent = await sendAndCapture(withoutBirthDetails(), {});
                expect(sent.amountType).toBe("SEND");
                expect(sent.quoteRequestExtensions).toBeUndefined();
                expect(sent.transferRequestExtensions).toBeUndefined();
            });

            test("default: with birth details the purpose code is sent as before", async ()=>{
                const req = sendMoneyReqDTO();
                req.purposeCode = "P2P";
                const sent = await sendAndCapture(req, {});
                expect(sent.quoteRequestExtensions).toContainEqual(purposeEntry);
                expect(sent.transferRequestExtensions).toContainEqual(purposeEntry);
            });

            test("ALWAYS_SEND_PURPOSE_CODE: the purpose code is the only extension, in quote and transfer", async ()=>{
                const sent = await sendAndCapture(withoutBirthDetails(), { ALWAYS_SEND_PURPOSE_CODE: true });
                expect(sent.quoteRequestExtensions).toEqual([purposeEntry]);
                expect(sent.transferRequestExtensions).toEqual([purposeEntry]);
            });

            test("ALWAYS_SEND_PURPOSE_CODE: nothing is sent when the request has no purpose code", async ()=>{
                const req = withoutBirthDetails();
                req.purposeCode = "";
                const sent = await sendAndCapture(req, { ALWAYS_SEND_PURPOSE_CODE: true });
                expect(sent.quoteRequestExtensions).toBeUndefined();
            });

            test("SEND_MONEY_AMOUNT_TYPE RECEIVE: the payee receives the entered amount", async ()=>{
                const req = sendMoneyReqDTO();
                req.receiveCurrency = req.sendCurrency;
                const sent = await sendAndCapture(req, { SEND_MONEY_AMOUNT_TYPE: "RECEIVE" });
                expect(sent.amountType).toBe("RECEIVE");
                expect(sent.currency).toBe(req.sendCurrency);
            });

            test("SEND_MONEY_AMOUNT_TYPE RECEIVE: an empty receive currency falls back to the send currency", async ()=>{
                const req = sendMoneyReqDTO();
                req.receiveCurrency = "" as typeof req.receiveCurrency;
                const sent = await sendAndCapture(req, { SEND_MONEY_AMOUNT_TYPE: "RECEIVE" });
                expect(sent.amountType).toBe("RECEIVE");
                expect(sent.currency).toBe(req.sendCurrency);
            });

            test("SEND_MONEY_AMOUNT_TYPE RECEIVE: a different receive currency is refused, not sent as another amount", async ()=>{
                await expect(
                    sendAndCapture(sendMoneyReqDTO(), { SEND_MONEY_AMOUNT_TYPE: "RECEIVE" }),
                ).rejects.toThrow();
            });
        });

        describe("P2M fee model, declared fee and extensions", ()=>{
            type Settings = { CURRENCY_MODE?: "single" | "multiple"; P2M_FEE_MODEL?: "on_top" | "deducted"; ALWAYS_SEND_PURPOSE_CODE?: boolean };
            const FEE = "CdtTrfTxInf.RgltryRptg.Dtls.";

            const run = async (
                call: (agg: NonNullable<typeof coreConnector.dfspCoreConnectorAggregate>) => Promise<unknown>,
                settings: Settings,
            ) => {
                if(!coreConnector.sdkClient || !coreConnector.dfspCoreConnectorAggregate){
                    throw Error("Core connector not initialised");
                }
                const agg = coreConnector.dfspCoreConnectorAggregate;
                const before = { ...agg.cbsConfig };
                Object.assign(agg.cbsConfig, settings);
                const initiate = jest.fn().mockResolvedValueOnce({
                    ...sdkInitiateTransferResponseDto(MSISDN, "WAITING_FOR_QUOTE_ACCEPTANCE")
                });
                coreConnector.sdkClient.initiateTransfer = initiate;
                coreConnector.sdkClient.updateTransfer = jest.fn().mockResolvedValueOnce({
                    ...sdkInitiateTransferResponseDto(MSISDN, "WAITING_FOR_CONVERSION_ACCEPTANCE")
                });
                try {
                    await call(agg);
                } finally {
                    delete agg.cbsConfig.P2M_FEE_MODEL;
                    delete agg.cbsConfig.CURRENCY_MODE;
                    delete agg.cbsConfig.ALWAYS_SEND_PURPOSE_CODE;
                    Object.assign(agg.cbsConfig, before);
                }
                return initiate.mock.calls[0]?.[0];
            };
            const merchant = () => {
                const req = merchantPaymentReqDTO();
                req.receiveCurrency = req.sendCurrency;
                return req;
            };
            const asSend = (r: ReturnType<typeof merchantPaymentReqDTO>) => r as unknown as ReturnType<typeof sendMoneyReqDTO>;

            test("merchant payment default is unchanged: RECEIVE", async ()=>{
                const req = merchant();
                const sent = await run((a)=>a.sendMoney(asSend(req),"RECEIVE","merchant-payment"), { CURRENCY_MODE: "single" });
                expect(sent.amountType).toBe("RECEIVE");
                expect(sent.amount).toBe(req.receiveAmount);
            });

            test("merchant payment with on_top stays RECEIVE", async ()=>{
                const sent = await run((a)=>a.sendMoney(asSend(merchant()),"RECEIVE","merchant-payment"), { CURRENCY_MODE: "single", P2M_FEE_MODEL: "on_top" });
                expect(sent.amountType).toBe("RECEIVE");
            });

            test("merchant payment with deducted is a SEND of the entered price", async ()=>{
                const req = merchant();
                const sent = await run((a)=>a.sendMoney(asSend(req),"RECEIVE","merchant-payment"), { CURRENCY_MODE: "single", P2M_FEE_MODEL: "deducted" });
                expect(sent.amountType).toBe("SEND");
                expect(sent.amount).toBe(req.receiveAmount);
                expect(sent.currency).toBe(req.sendCurrency);
            });

            test("deducted applies only to merchant payments, not to send-money", async ()=>{
                const sent = await run((a)=>a.sendMoney(sendMoneyReqDTO(),"SEND"), { CURRENCY_MODE: "multiple", P2M_FEE_MODEL: "deducted" });
                expect(sent.amountType).toBe("SEND");
            });

            test("deducted is refused outside single-currency mode", async ()=>{
                await expect(
                    run((a)=>a.sendMoney(asSend(merchant()),"RECEIVE","merchant-payment"), { CURRENCY_MODE: "multiple", P2M_FEE_MODEL: "deducted" }),
                ).rejects.toThrow();
            });

            test("deducted is refused when the receive currency differs", async ()=>{
                const req = merchantPaymentReqDTO(); // receive KES, send UGX
                await expect(
                    run((a)=>a.sendMoney(asSend(req),"RECEIVE","merchant-payment"), { CURRENCY_MODE: "single", P2M_FEE_MODEL: "deducted" }),
                ).rejects.toThrow();
            });

            test("declaredFee: sent as extensions in quote and transfer, trailing zeros removed, purpose code added", async ()=>{
                const req = sendMoneyReqDTO();
                req.purposeCode = "P2P";
                (req.payer as { DateAndPlaceOfBirth?: unknown }).DateAndPlaceOfBirth = undefined;
                req.receiveCurrency = req.sendCurrency;
                req.declaredFee = { amount: "1.50", currency: "GMD" };
                const sent = await run((a)=>a.sendMoney(req,"SEND"), { CURRENCY_MODE: "single" });
                const expected = [
                    { key: "CdtTrfTxInf.Purp.Cd", value: "P2P" },
                    { key: `${FEE}Tp`, value: "DFSP_FEE" },
                    { key: `${FEE}Cd`, value: "P2P" },
                    { key: `${FEE}Amt.ActiveOrHistoricCurrencyAndAmount`, value: "1.5" },
                    { key: `${FEE}Amt.Ccy`, value: "GMD" },
                ];
                expect(sent.quoteRequestExtensions).toEqual(expected);
                expect(sent.transferRequestExtensions).toEqual(expected);
            });

            test("declaredFee: a whole amount keeps its zeros (10 stays 10)", async ()=>{
                const req = sendMoneyReqDTO();
                req.purposeCode = "P2P";
                req.declaredFee = { amount: "10", currency: "GMD" };
                const sent = await run((a)=>a.sendMoney(req,"SEND"), {});
                expect(sent.quoteRequestExtensions).toContainEqual({ key: `${FEE}Amt.ActiveOrHistoricCurrencyAndAmount`, value: "10" });
            });

            test("declaredFee: refused without a purpose code or with a bad amount", async ()=>{
                const noPurpose = sendMoneyReqDTO();
                noPurpose.purposeCode = "";
                noPurpose.declaredFee = { amount: "1", currency: "GMD" };
                await expect(run((a)=>a.sendMoney(noPurpose,"SEND"), {})).rejects.toThrow();
                for (const amount of ["-1", "1e3", "1.5000", "abc", ""]) {
                    const req = sendMoneyReqDTO();
                    req.purposeCode = "P2P";
                    req.declaredFee = { amount, currency: "GMD" };
                    await expect(run((a)=>a.sendMoney(req,"SEND"), {})).rejects.toThrow();
                }
            });

            test("extensionList: an allowed key is added after the connector's own entries", async ()=>{
                const req = sendMoneyReqDTO();
                req.purposeCode = "P2P";
                req.extensionList = [{ key: "CdtTrfTxInf.InstrForCdtrAgt.InstrInf", value: "invoice 42" }];
                const sent = await run((a)=>a.sendMoney(req,"SEND"), {});
                expect(sent.quoteRequestExtensions).toContainEqual({ key: "CdtTrfTxInf.Purp.Cd", value: "P2P" });
                expect(sent.quoteRequestExtensions[sent.quoteRequestExtensions.length - 1]).toEqual(req.extensionList[0]);
            });

            test("extensionList: a key the connector sets itself, or any other prefix, is refused", async ()=>{
                for (const key of ["CdtTrfTxInf.Dbtr.Nm", "CdtTrfTxInf.Purp.Cd", "CdtTrfTxInf.Dbtr.Id.PrvtId.DtAndPlcOfBirth.BirthDt", "Other.Key"]) {
                    const req = sendMoneyReqDTO();
                    req.purposeCode = "P2P";
                    req.extensionList = [{ key, value: "x" }];
                    await expect(run((a)=>a.sendMoney(req,"SEND"), {})).rejects.toThrow();
                }
            });

            test("extensionList: a repeated key, a key repeating the declared fee, too many entries, and long values are refused", async ()=>{
                const mk = (list: { key: string; value: string }[], withFee = false) => {
                    const req = sendMoneyReqDTO();
                    req.purposeCode = "P2P";
                    req.extensionList = list;
                    if (withFee) req.declaredFee = { amount: "1", currency: "GMD" };
                    return req;
                };
                const k = "CdtTrfTxInf.RgltryRptg.A";
                await expect(run((a)=>a.sendMoney(mk([{ key: k, value: "1" }, { key: k, value: "2" }]),"SEND"), {})).rejects.toThrow();
                await expect(run((a)=>a.sendMoney(mk([{ key: `${FEE}Tp`, value: "X" }], true),"SEND"), {})).rejects.toThrow();
                const many = Array.from({ length: 21 }, (_, i) => ({ key: `CdtTrfTxInf.RgltryRptg.K${i}`, value: "v" }));
                await expect(run((a)=>a.sendMoney(mk(many),"SEND"), {})).rejects.toThrow();
                await expect(run((a)=>a.sendMoney(mk([{ key: k, value: "v".repeat(513) }]),"SEND"), {})).rejects.toThrow();
            });

            test("no new fields: the extensions are exactly what they were", async ()=>{
                const req = sendMoneyReqDTO();
                req.purposeCode = "P2P";
                const sent = await run((a)=>a.sendMoney(req,"SEND"), {});
                expect(sent.quoteRequestExtensions.map((e: { key: string })=>e.key)).not.toContain(`${FEE}Tp`);
            });

            describe("a merchant fee passes the default checks (no hook)", ()=>{
                // Price 100, merchant fee 0.5, no commission. The merchant receives 99.5.
                const quoted = (amountType: "SEND" | "RECEIVE", amount: string, receive: string) => {
                    const t = reserveTransferDTO(amount);
                    t.amountType = amountType;
                    t.quote.transferAmount = "100";
                    t.quote.payeeFspFeeAmount = "0.5";
                    t.quote.payeeReceiveAmount = receive;
                    t.quote.payeeFspCommissionAmount = "0";
                    return t;
                };
                const payee = () => {
                    if(!coreConnector.sdkClient || !coreConnector.cbsClient){
                        throw Error("Core connector not initialised");
                    }
                    return new DFSPCoreConnectorAggregate(coreConnector.sdkClient, coreConnector.cbsClient, dfspConfig.cbs as never, logger);
                };

                test("payee side, SEND: price 100, fee 0.5, merchant receives 99.5 is accepted", async ()=>{
                    await expect(payee().receiveAndReserveTransfer(quoted("SEND", "100", "99.5"))).resolves.toBeDefined();
                });

                test("payee side, RECEIVE: the same fee taken out of the receipt is refused", async ()=>{
                    await expect(payee().receiveAndReserveTransfer(quoted("RECEIVE", "100", "99.5"))).rejects.toThrow();
                });

                test("payee side, RECEIVE (on_top): fee charged on top, merchant receives 100, is accepted", async ()=>{
                    await expect(payee().receiveAndReserveTransfer(quoted("RECEIVE", "100.5", "100"))).resolves.toBeDefined();
                });

                test("payer side, single currency, deducted: a returned quote carrying the fee is passed on, not refused", async ()=>{
                    if(!coreConnector.sdkClient || !coreConnector.dfspCoreConnectorAggregate){
                        throw Error("Core connector not initialised");
                    }
                    const agg = coreConnector.dfspCoreConnectorAggregate;
                    const res = sdkInitiateTransferResponseDto(MSISDN, "WAITING_FOR_QUOTE_ACCEPTANCE");
                    const body = res.data.quoteResponse!.body;
                    body.transferAmount.amount = "100";
                    body.payeeFspFee = { currency: body.transferAmount.currency, amount: "0.5" };
                    body.payeeReceiveAmount = { currency: body.transferAmount.currency, amount: "99.5" };
                    res.data.amountType = "SEND";
                    res.data.amount = "100";
                    coreConnector.sdkClient.initiateTransfer = jest.fn().mockResolvedValueOnce(res);
                    Object.assign(agg.cbsConfig, { CURRENCY_MODE: "single", P2M_FEE_MODEL: "deducted" });
                    try {
                        const out = await agg.sendMoney(asSend(merchant()),"RECEIVE","merchant-payment");
                        expect(out.targetFees).toBe("0.5");
                        expect(out.receiveAmount).toBe("99.5");
                    } finally {
                        delete agg.cbsConfig.CURRENCY_MODE;
                        delete agg.cbsConfig.P2M_FEE_MODEL;
                    }
                });
            });

            describe("returnedQuote hook (payer side, multi-currency)", ()=>{
                const payerSide = (hook: Parameters<typeof jest.fn>[0] | undefined, state: "WAITING_FOR_QUOTE_ACCEPTANCE" = "WAITING_FOR_QUOTE_ACCEPTANCE") => {
                    if(!coreConnector.sdkClient || !coreConnector.cbsClient){
                        throw Error("Core connector not initialised");
                    }
                    const agg = new DFSPCoreConnectorAggregate(
                        coreConnector.sdkClient, coreConnector.cbsClient, { ...(dfspConfig.cbs as object), CURRENCY_MODE: "multiple" } as never, logger,
                        hook ? { returnedQuote: hook as never } : {},
                    );
                    coreConnector.sdkClient.initiateTransfer = jest.fn().mockResolvedValueOnce(sdkInitiateTransferResponseDto(MSISDN, state));
                    const update = jest.fn().mockResolvedValue(sdkInitiateTransferResponseDto(MSISDN, "WAITING_FOR_CONVERSION_ACCEPTANCE"));
                    coreConnector.sdkClient.updateTransfer = update;
                    return { agg, update };
                };

                test("the hook gets the quote and the default result, and its answer is final: a rejection declines the quote", async ()=>{
                    const hook = jest.fn(() => ({ result: false, message: ["custom"] }));
                    const { agg, update } = payerSide(hook);
                    await expect(agg.sendMoney(sendMoneyReqDTO(),"RECEIVE")).rejects.toThrow();
                    expect(hook).toHaveBeenCalledTimes(1);
                    const [quote, defaultResult] = hook.mock.calls[0] as unknown as [{ transferId?: string }, { result: boolean; message: string[] }];
                    expect(quote.transferId).toBeDefined();
                    expect(typeof defaultResult.result).toBe("boolean");
                    expect(update).toHaveBeenCalledWith({ acceptQuote: false }, expect.anything());
                });

                test("a hook can accept a quote the default refuses", async ()=>{
                    const base = payerSide(undefined);
                    // The default refuses this quote: the receive amount does not match the transfer amount.
                    const refused = sdkInitiateTransferResponseDto(MSISDN, "WAITING_FOR_QUOTE_ACCEPTANCE");
                    refused.data.quoteResponse!.body.payeeReceiveAmount!.amount = "1";
                    coreConnector.sdkClient!.initiateTransfer = jest.fn().mockResolvedValue(refused);
                    await expect(base.agg.sendMoney(sendMoneyReqDTO(),"RECEIVE")).rejects.toThrow();

                    const hook = jest.fn((_q: unknown, d: { result: boolean; message: string[] }) => ({ result: true, message: d.message }));
                    const { agg, update } = payerSide(hook);
                    coreConnector.sdkClient!.initiateTransfer = jest.fn().mockResolvedValue(refused);
                    await expect(agg.sendMoney(sendMoneyReqDTO(),"RECEIVE")).resolves.toBeDefined();
                    expect(hook).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ result: false }));
                    expect(update).toHaveBeenCalledWith({ acceptQuote: true }, expect.anything());
                });

                test("with no hook the default decides, as before", async ()=>{
                    const { agg } = payerSide(undefined);
                    await expect(agg.sendMoney(sendMoneyReqDTO(),"RECEIVE")).resolves.toBeDefined();
                });
            });

            test("validation override: the default refuses an inconsistent quote, an inboundQuote hook can accept it", async ()=>{
                if(!coreConnector.sdkClient || !coreConnector.cbsClient){
                    throw Error("Core connector not initialised");
                }
                const bad = reserveTransferDTO("100");
                bad.quote.payeeReceiveAmount = "1";
                const withoutHook = new DFSPCoreConnectorAggregate(coreConnector.sdkClient, coreConnector.cbsClient, dfspConfig.cbs as never, logger);
                await expect(withoutHook.receiveAndReserveTransfer(bad)).rejects.toThrow();
                const hook = jest.fn((_t: unknown, d: { result: boolean; message: string[] }) => ({ result: true, message: d.message }));
                const withHook = new DFSPCoreConnectorAggregate(coreConnector.sdkClient, coreConnector.cbsClient, dfspConfig.cbs as never, logger, { inboundQuote: hook });
                await expect(withHook.receiveAndReserveTransfer(bad)).resolves.toBeDefined();
                expect(hook).toHaveBeenCalledWith(bad, expect.objectContaining({ result: false }));
            });
        });

        test("Test Confirm Send Money", async ()=>{
            if(!coreConnector.sdkClient){
                throw Error("SDK Client undefined in core connector");
            }
            // Arrange
            const confirmSendMoneyReq = confirmSendMoneyDTO();
            coreConnector.sdkClient.updateTransfer = jest.fn().mockResolvedValueOnce({
                ...sdkInitiateTransferResponseDto(MSISDN, "COMPLETED")
            });
            const sdkSpyUpdate = jest.spyOn(coreConnector.sdkClient,"updateTransfer");
            // Act
            const res = await coreConnector.dfspCoreConnectorAggregate?.updateSendMoney(confirmSendMoneyReq,randomUUID());
            //Assert
            expect(res?.transferId).toBeDefined();
            expect(sdkSpyUpdate).toHaveBeenCalled();
        });

        test("Test add accounts", async ()=>{
            if(!coreConnector.sdkClient){
                throw Error("SDK Client undefined in core connector");
            }
            // Arrange
            const postAccountsReq = postAccountsReqDTO();
            coreConnector.sdkClient.postAccounts = jest.fn().mockResolvedValueOnce(undefined);
            const sdkPostAccountSpy = jest.spyOn(coreConnector.sdkClient,"postAccounts");
            // Act
            await coreConnector.dfspCoreConnectorAggregate?.postAccounts(postAccountsReq);
            // Assert
            expect(sdkPostAccountSpy).toHaveBeenCalled();
        });

        test("Test delete accounts", async ()=>{
            if(!coreConnector.sdkClient){
                throw Error("SDK Client undefined in core connector");
            }
            // Arrange 
            coreConnector.sdkClient.deleteAccounts = jest.fn().mockResolvedValueOnce(undefined);
            const sdkDeleteAccountSpy = jest.spyOn(coreConnector.sdkClient,"deleteAccounts");

            //Act
            await coreConnector.dfspCoreConnectorAggregate?.deleteAccounts(MSISDN,IDTYPE);
            // Assert
            expect(sdkDeleteAccountSpy).toHaveBeenCalled();
        });

        test("Test get Transfers", async ()=>{
            if(!coreConnector.sdkClient){
                throw Error("SDK Client undefined in core connector");
            }
            //Arrange 
            coreConnector.sdkClient.getTransfers = jest.fn().mockResolvedValueOnce({
                ...getTransfersResponseDTO("COMPLETED")
            });
            const sdkGetTransfersSpy = jest.spyOn(coreConnector.sdkClient, "getTransfers");
            //Act
            const res = await coreConnector.dfspCoreConnectorAggregate?.getTransfers(crypto.randomUUID());
            // Assert
            expect(sdkGetTransfersSpy).toHaveBeenCalled();
            expect(res?.currentState).toEqual("COMPLETED");
        });
    });
    
});

