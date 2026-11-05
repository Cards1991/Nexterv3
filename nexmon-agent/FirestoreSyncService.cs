using System;
using System.Collections.Generic;
using System.Globalization;
using System.Net;
using System.Text;
using System.Web.Script.Serialization;

namespace NexmonAgent
{
    public class FirestoreSyncService
    {
        public bool SyncSummary(
            string projectId,
            string idToken,
            KeyboardAuditSummary summary)
        {
            if (summary == null ||
                string.IsNullOrWhiteSpace(projectId) ||
                string.IsNullOrWhiteSpace(idToken))
            {
                return false;
            }

            try
            {
                string url = string.Format(
                    CultureInfo.InvariantCulture,
                    "https://firestore.googleapis.com/v1/projects/{0}/databases/(default)/documents/nexmon_keyboard_audit",
                    Uri.EscapeDataString(projectId)
                );

                var fields =
                    new Dictionary<string, object>
                    {
                        {
                            "deviceId",
                            new Dictionary<string, object>
                            {
                                { "stringValue", summary.DeviceId }
                            }
                        },
                        {
                            "hostname",
                            new Dictionary<string, object>
                            {
                                { "stringValue", summary.Hostname }
                            }
                        },
                        {
                            "windowsUser",
                            new Dictionary<string, object>
                            {
                                { "stringValue", summary.WindowsUser }
                            }
                        },
                        {
                            "corporateApp",
                            new Dictionary<string, object>
                            {
                                { "stringValue", summary.CorporateApp }
                            }
                        },
                        {
                            "keyPressCount",
                            new Dictionary<string, object>
                            {
                                {
                                    "integerValue",
                                    summary.InputActivityEvents.ToString(
                                        CultureInfo.InvariantCulture)
                                }
                            }
                        },
                        {
                            "inputActivityEvents",
                            new Dictionary<string, object>
                            {
                                {
                                    "integerValue",
                                    summary.InputActivityEvents.ToString(
                                        CultureInfo.InvariantCulture)
                                }
                            }
                        },
                        {
                            "authorizedFieldEvents",
                            new Dictionary<string, object>
                            {
                                {
                                    "integerValue",
                                    summary.AuthorizedFieldEvents.ToString(
                                        CultureInfo.InvariantCulture)
                                }
                            }
                        },
                        {
                            "typingFrequencyPerMin",
                            new Dictionary<string, object>
                            {
                                {
                                    "doubleValue",
                                    summary.TypingFrequencyPerMin
                                }
                            }
                        },
                        {
                            "activeSeconds",
                            new Dictionary<string, object>
                            {
                                {
                                    "integerValue",
                                    summary.ActiveSeconds.ToString(
                                        CultureInfo.InvariantCulture)
                                }
                            }
                        },
                        {
                            "idleSeconds",
                            new Dictionary<string, object>
                            {
                                {
                                    "integerValue",
                                    summary.IdleSeconds.ToString(
                                        CultureInfo.InvariantCulture)
                                }
                            }
                        },
                        {
                            "measurementErrors",
                            new Dictionary<string, object>
                            {
                                {
                                    "integerValue",
                                    summary.MeasurementErrors.ToString(
                                        CultureInfo.InvariantCulture)
                                }
                            }
                        },
                        {
                            "periodStart",
                            new Dictionary<string, object>
                            {
                                { "stringValue", summary.PeriodStartIso }
                            }
                        },
                        {
                            "periodEnd",
                            new Dictionary<string, object>
                            {
                                { "stringValue", summary.PeriodEndIso }
                            }
                        },
                        {
                            "timestamp",
                            new Dictionary<string, object>
                            {
                                { "timestampValue", summary.PeriodEndIso }
                            }
                        }
                    };

                var document =
                    new Dictionary<string, object>
                    {
                        { "fields", fields }
                    };

                var serializer =
                    new JavaScriptSerializer();

                string payload =
                    serializer.Serialize(document);

                using (var client = new WebClient())
                {
                    client.Encoding = Encoding.UTF8;

                    client.Headers[HttpRequestHeader.ContentType] =
                        "application/json";

                    client.Headers[HttpRequestHeader.Authorization] =
                        "Bearer " + idToken;

                    client.UploadString(
                        url,
                        "POST",
                        payload
                    );
                }

                return true;
            }
            catch (WebException)
            {
                return false;
            }
            catch
            {
                return false;
            }
        }
    }
}

