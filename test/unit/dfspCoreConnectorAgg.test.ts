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
import { confirmSendMoneyDTO, dfspConfig, getTransfersResponseDTO, postAccountsReqDTO, quoteRequestDTO, reserveTransferDTO, sdkInitiateTransferResponseDto, sendMoneyReqDTO, transferNotificationDTO } from "../fixtures";
import { MockCBSClient } from "../mocks";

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

