package mqtt

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"os"
	"sync/atomic"
	"time"

	"github.com/eclipse/paho.golang/autopaho"
	"github.com/eclipse/paho.golang/paho"
)

const qos = 1

var errNotConnected = errors.New("no connection to the MQTT broker")

// Options say how to reach the broker. Connections always use TLS.
type Options struct {
	Address    string
	CAFile     string
	CertFile   string
	KeyFile    string
	ServerName string
	ClientID   string
	// OnConnected, if set, runs on every connection, once messages can be sent and received.
	OnConnected func()
}

// Client is one connection to the broker. It connects in the background and again whenever the connection breaks.
type Client struct {
	conn      *autopaho.ConnectionManager
	connected atomic.Bool
}

// Connect returns at once; the connection may come up later. It subscribes to the topics on every connection and passes
// their messages to receive, one after another. receive must return quickly.
func Connect(ctx context.Context, o Options, logger *slog.Logger, topics []string, receive func(topic string, payload []byte)) (*Client, error) {
	tlsConfig, err := o.tls()
	if err != nil {
		return nil, err
	}
	c := &Client{}
	conn, err := autopaho.NewConnection(ctx, autopaho.ClientConfig{
		ServerUrls: []*url.URL{{Scheme: "tls", Host: o.Address}},
		TlsCfg:     tlsConfig,
		KeepAlive:  15,
		// No session is kept, so nothing sent before a break reaches a valve after it.
		CleanStartOnInitialConnection: true,
		SessionExpiryInterval:         0,
		ConnectTimeout:                5 * time.Second,
		ReconnectBackoff:              func(int) time.Duration { return 2 * time.Second },
		OnConnectionUp: func(conn *autopaho.ConnectionManager, _ *paho.Connack) {
			go func() { // it must not block here
				if subscribe(ctx, conn, topics, logger) {
					c.connected.Store(true)
					logger.Info("connected to the MQTT broker")
					if o.OnConnected != nil {
						o.OnConnected()
					}
				}
			}()
		},
		OnConnectionDown: func() bool {
			c.connected.Store(false)
			logger.Warn("connection to the MQTT broker lost")
			return true
		},
		OnConnectError: func(err error) { logger.Warn("cannot connect to the MQTT broker", "error", err) },
		ClientConfig: paho.ClientConfig{
			ClientID: o.ClientID,
			OnPublishReceived: []func(paho.PublishReceived) (bool, error){func(p paho.PublishReceived) (bool, error) {
				receive(p.Packet.Topic, p.Packet.Payload)
				return true, nil
			}},
		},
	})
	if err != nil {
		return nil, err
	}
	c.conn = conn
	return c, nil
}

// subscribe tries until it works. It returns false when the connection is gone: the next one starts over.
func subscribe(ctx context.Context, conn *autopaho.ConnectionManager, topics []string, logger *slog.Logger) bool {
	s := &paho.Subscribe{}
	for _, t := range topics {
		s.Subscriptions = append(s.Subscriptions, paho.SubscribeOptions{Topic: t, QoS: qos})
	}
	for {
		_, err := conn.Subscribe(ctx, s) // the client limits the wait
		switch {
		case err == nil:
			return true
		case errors.Is(err, autopaho.ConnectionDownError) || ctx.Err() != nil:
			return false
		}
		logger.Error("cannot subscribe at the MQTT broker", "error", err)
		select {
		case <-ctx.Done():
			return false
		case <-time.After(2 * time.Second):
		}
	}
}

// Connected says that messages can be sent, and that answers will be received.
func (c *Client) Connected() bool { return c.connected.Load() }

// Publish returns when the broker has the message. It fails at once without a connection. Messages are never retained.
func (c *Client) Publish(ctx context.Context, topic string, payload []byte) error {
	if !c.Connected() {
		return errNotConnected
	}
	_, err := c.conn.Publish(ctx, &paho.Publish{Topic: topic, QoS: qos, Payload: payload})
	return err
}

// Close says goodbye to the broker.
func (c *Client) Close(ctx context.Context) error {
	err := c.conn.Disconnect(ctx)
	if errors.Is(err, autopaho.ConnectionDownError) {
		return nil
	}
	return err
}

func (o Options) tls() (*tls.Config, error) {
	cfg := &tls.Config{MinVersion: tls.VersionTLS12, ServerName: o.ServerName}
	if o.CAFile != "" {
		pem, err := os.ReadFile(o.CAFile)
		if err != nil {
			return nil, fmt.Errorf("AQUA_MQTT_CA_FILE: %w", err)
		}
		cfg.RootCAs = x509.NewCertPool()
		if !cfg.RootCAs.AppendCertsFromPEM(pem) {
			return nil, errors.New("AQUA_MQTT_CA_FILE holds no certificate")
		}
	}
	if o.CertFile != "" {
		cert, err := tls.LoadX509KeyPair(o.CertFile, o.KeyFile)
		if err != nil {
			return nil, fmt.Errorf("AQUA_MQTT_CERT_FILE and AQUA_MQTT_KEY_FILE: %w", err)
		}
		cfg.Certificates = []tls.Certificate{cert}
	}
	return cfg, nil
}
