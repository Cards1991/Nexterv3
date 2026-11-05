
using System;
using System.Collections.Generic;

namespace NexmonAgent
{
    public class KeyboardInputAnalyzer
    {
        private readonly object _sync = new object();

        private long _totalEvents;

        public event Action<KeyboardInputEvent> EventReceived;

        public long TotalEvents
        {
            get
            {
                lock (_sync)
                    return _totalEvents;
            }
        }

        public void RegisterInput(
            string deviceId,
            string applicationId,
            string fieldId,
            string eventType)
        {
            if (string.IsNullOrWhiteSpace(applicationId) ||
                string.IsNullOrWhiteSpace(fieldId))
                return;

            var inputEvent = new KeyboardInputEvent
            {
                DeviceId = deviceId ?? "UNKNOWN",
                ApplicationId = applicationId,
                FieldId = fieldId,
                EventType = eventType ?? "Input",
                TimestampUtc = DateTime.UtcNow
            };

            lock (_sync)
            {
                _totalEvents++;
            }

            var handler = EventReceived;
            if (handler != null)
            {
                handler(inputEvent);
            }
        }
    }
}
